import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { callLLM, extractJSON } from '@/lib/llm'
import { apiError, apiSuccess } from '@/lib/api'
import { AuthError, requireAuth, refundUsage } from '@/lib/auth'
import { captureServerException } from '@/lib/posthog-server'
import { encodeSnapshot, legacyInt, readReport, type ContentOpp, type Insights, type Snapshot } from '@/lib/competitor-report'
import { metricText, metrics, type Metric } from '@/lib/metrics'
import { normalizeDomain, reasonText } from '@/lib/metrics/metric'

export const runtime = 'nodejs'
export const maxDuration = 60

interface AIInsights extends Insights {
  missingEntities?: string[]
  /** `keyword` is used to look up that keyword's measured volume, and is not stored. */
  contentOpps?: Array<{ title: string; opportunity: string; keyword?: string }>
}

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    // Was getProUser() (tier check only, no quota) — this fires the model plus six
    // DataForSEO lookups per request, easily the most expensive
    // single call in the app, so it belongs behind monthly-quota enforcement like
    // every other billable analysis.
    const user = await requireAuth('competitor-spy')
    clerkId = user.clerkId
    charged = user.userId
    const { domainUrl, userDomain: userDomainRaw } = await req.json()
    if (!domainUrl) throw new AuthError(400, 'domainUrl is required')

    const domainName = normalizeDomain(String(domainUrl))
    if (!domainName) {
      throw new AuthError(400, 'Invalid domain. Enter a domain like "ahrefs.com"')
    }
    // Optional: keyword gaps need a second domain to compare against, nothing else does.
    const userDomain = userDomainRaw ? normalizeDomain(String(userDomainRaw)) : null
    if (userDomainRaw && !userDomain) throw new AuthError(400, 'Your own domain is not valid. Enter it like "yoursite.com", or leave it empty')

    const [domain, links, keywords, pages, gaps, priorRow] = await Promise.all([
      metrics.getDomainMetrics(domainName),
      metrics.getBacklinks(domainName, { topReferringDomains: 8 }),
      metrics.getRankedKeywords(domainName, { limit: 20 }),
      metrics.getTopPages(domainName, { limit: 5 }),
      userDomain ? metrics.getKeywordGaps(userDomain, domainName, { limit: 10 }) : null,
      prisma.competitorAnalysis.findFirst({ where: { userId: user.userId, domainName }, orderBy: { createdAt: 'desc' } }).catch(() => null),
    ])

    // Nothing measured is not a report. Thrown, so the catch refunds the run.
    const all = Object.values(domain.metrics)
    if (all.every(m => m.value === null)) {
      const reasons = all.flatMap(m => m.value === null ? [m.reason] : [])
      const failure = reasons.find(r => r !== 'no_data')
      throw failure
        ? new AuthError(503, `We could not analyze ${domainName}: ${reasonText(failure)}. You have not been charged for this run.`)
        : new AuthError(422, `There is no search or backlink data for ${domainName}. Check the spelling. You have not been charged for this run.`)
    }

    // Two measured totals, and only if the newer one is newer: a cached answer is the same number.
    const now = domain.metrics.backlinks
    const before = priorRow ? readReport(priorRow).metrics.backlinks : null
    const backlinksChange = now.value !== null && before?.value != null && before.asOf && now.asOf !== before.asOf
      ? { value: now.value - before.value, since: before.asOf }
      : null

    const snapshot: Snapshot = {
      metrics: domain.metrics,
      backlinksChange,
      topKeywords: { rows: keywords.keywords, reason: keywords.reason },
      topReferrers: { rows: links.topReferringDomains, reason: links.topReason },
      topPages: { rows: pages.rows, reason: pages.reason },
      keywordGaps: gaps ? { rows: gaps.rows, reason: gaps.reason } : { rows: null, reason: 'not_requested' },
    }

    // Only what was measured goes in the prompt. A missing line is left out rather than guessed,
    // and the model is told not to fill it in.
    const line = (label: string, m: Metric) => m.value === null ? null : `${label}: ${metricText(m)}`
    const gapRows = snapshot.keywordGaps.rows ?? []
    const keywordRows = snapshot.topKeywords.rows ?? []
    const facts = [
      line('Estimated organic visits a month (US)', domain.metrics.traffic),
      line('Keywords ranked (US)', domain.metrics.rankedKeywords),
      line('Domain rating, 0-100', domain.metrics.domainRating),
      line('Backlinks', domain.metrics.backlinks),
      line('Referring domains', domain.metrics.referringDomains),
      keywordRows.length ? `Top keywords: ${keywordRows.slice(0, 8).map(k => k.keyword).join(', ')}` : null,
      snapshot.topReferrers.rows?.length ? `Top backlink sources: ${snapshot.topReferrers.rows.slice(0, 4).map(b => b.domain).join(', ')}` : null,
      gapRows.length ? `Keywords they rank for and ${userDomain} does not: ${gapRows.slice(0, 8).map(g => g.keyword).join(', ')}` : null,
    ].filter(Boolean)
    const hasKeywords = keywordRows.length > 0 || gapRows.length > 0

    let insights: Insights | null = null
    let missingEntities: string[] = []
    let contentOpps: ContentOpp[] = []
    try {
      const raw = await callLLM(
        'You are an expert SEO competitive analyst. Return ONLY valid JSON — no markdown, no backticks.',
        `Analyze this measured SEO data for ${domainName} and return JSON insights:

${facts.join('\n')}

Return ONLY this JSON object:
{
  "strengths": ["strength 1", "strength 2", "strength 3"],
  "weaknesses": ["weakness 1", "weakness 2", "weakness 3"],
  "topOpportunity": "single best actionable opportunity to beat them",
  "threatLevel": "low|medium|high",
  "missingEntities": ["topic/entity 1", "topic/entity 2", "topic/entity 3", "topic/entity 4", "topic/entity 5"],
  "contentOpps": [
    {"title": "specific content piece title", "opportunity": "why this is a gap worth filling", "keyword": "the exact keyword above this piece would target, or empty string"}
  ]
}

Rules: use only the data above. It is everything we measured: never state or estimate a number, or describe anything, that is not in it, and give fewer strengths or weaknesses rather than guess. ${hasKeywords
          ? 'Base "missingEntities" on topics implied by the keywords above. Base "contentOpps" (exactly 3 items) on those keywords; each "keyword" must match one of them exactly, or be an empty string.'
          : 'No keyword data was available, so return [] for "missingEntities" and "contentOpps".'}`,
        700,
        'claude-haiku-4-5-20251001'
      )
      const ai = extractJSON<AIInsights>(raw)
      insights = { strengths: ai.strengths, weaknesses: ai.weaknesses, topOpportunity: ai.topOpportunity, threatLevel: ai.threatLevel }
      if (hasKeywords) {
        const volumes = new Map([...keywordRows, ...gapRows].map(k => [k.keyword, k.searchVolume]))
        missingEntities = ai.missingEntities ?? []
        contentOpps = (ai.contentOpps ?? []).map(o => ({
          title: o.title, opportunity: o.opportunity, searchVolume: volumes.get(o.keyword ?? '') ?? null,
        }))
      }
    } catch (e) {
      // The measurements are the report. Without the notes it says so; it does not get stock ones.
      console.error('[competitor-spy] AI notes failed:', e instanceof Error ? e.message : e)
    }

    const analysis = await prisma.competitorAnalysis.create({
      data: {
        userId: user.userId,
        domainUrl: domainName,
        domainName,
        userDomain,
        // readReport() is the only reader, and it takes every figure from the snapshot. These
        // columns cannot be null, so a 0 here may mean "not available": never read them directly.
        dataQuality: encodeSnapshot(snapshot),
        estimatedTraffic: legacyInt(domain.metrics.traffic),
        domainAuthority: domain.metrics.domainRating.value ?? 0,
        pageAuthority: 0,
        backlinksTotal: legacyInt(domain.metrics.backlinks),
        backlinksNew: 0,
        keywordCount: legacyInt(domain.metrics.rankedKeywords),
        contentCount: 0,
        avgContentLength: 0,
        topKeywords: '[]',
        brandKeywords: '[]',
        topPages: '[]',
        topBacklinks: '[]',
        backlinksSource: '[]',
        gapKeywords: '[]',
        missingEntities: JSON.stringify(missingEntities),
        contentOpps: JSON.stringify(contentOpps),
        aiInsights: insights ? JSON.stringify(insights) : null,
        lastAnalyzedAt: new Date(),
      },
    })

    return apiSuccess({ success: true, analysisId: analysis.id }, 201)
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'competitor-spy')

    await captureServerException(clerkId, e, { route: '/api/tools/competitor-spy/analyze' })
    return apiError(e)
  }
}

