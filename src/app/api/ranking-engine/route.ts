import { NextRequest } from 'next/server'
import { requireAuth, type AuthedUser, refundUsage, AuthError } from '@/lib/auth'
import { callLLM, extractJSON } from '@/lib/llm'
import { apiError, apiSuccess } from '@/lib/api'
import { prisma } from '@/lib/prisma'
import { captureServerEvent, captureServerException } from '@/lib/posthog-server'
import { getTopSerpResults, getKeywordMetrics, getSearchIntent, getRelatedKeywords } from '@/lib/dataforseo'
import { metrics, type Metric } from '@/lib/metrics'
import { crawlCompetitorPages } from '@/lib/competitor-crawl'
import { fetchPSIMetrics } from '@/lib/seo-audit/psi'

export const runtime = 'nodejs'
// Was previously unset (pure model call) — now also fires two real DataForSEO
// lookups in parallel with the model call, so give it the same explicit headroom
// used elsewhere in this codebase instead of the platform default.
export const maxDuration = 60

// The model is asked only for judgements. Anything measurable is left out of its schema, so it
// has nowhere to put an invented search volume, domain score or link count.
const SYSTEM = `You are an SEO ranking analyst. Return ONLY valid JSON matching this exact schema:
{"keyword":{"clusters":[{"name":"","keywords":[""]}]},"website":{"topical_score":0,"content_score":0,"eeat_score":0,"gaps":{"content":0,"topical":0}},"topical":{"cluster_pct":0,"covered":[],"missing":[],"semantic_score":0},"content_gaps":{"topics":[],"entities":[],"faqs":[],"schema":[]},"score":{"factors":{"content_depth":{"score":0},"topical_authority":{"score":0},"eeat":{"score":0}},"verdict":"","time_to_rank":""},"forecast":[{"scenario":"","actions":[],"probability":0}],"recommendations":{"blockers":[],"actions":[{"action":"","impact":"","effort":"","gain":0}]},"summary":""}
Rules: scores 0-100. verdict: "Not Recommended"|"Possible but Competitive"|"Highly Likely". time_to_rank: "3-6 Months"|"6-12 Months"|"12+ Months". gaps: negative=deficit(user below competitors),positive=advantage. 3 forecast scenarios(Quick Wins/Serious Investment/Full Authority Build). 2-3 clusters with 3-4 keywords each. 5 blockers max. 5-7 action items with impact/effort "High"|"Medium"|"Low" and gain 1-20. Use only the measured figures you are given. Never state or estimate a search volume, difficulty, CPC, domain authority, backlink, traffic or word count that is not in them.`

// Ranking Engine's country dropdown uses full names (client.tsx COUNTRY_OPTIONS);
// dataforseo.ts's location tables are keyed by short codes (Rank Tracker's
// convention). 'Other' has no direct mapping — falls back to US.
const COUNTRY_TO_LOCATION: Record<string, string> = {
  'United States': 'US', 'United Kingdom': 'GB', Australia: 'AU',
  Canada: 'CA', India: 'IN', Germany: 'DE',
}

/** What the model returns. Everything else passes through via the spread in apiSuccess. */
type ModelResult = {
  keyword?: Record<string, unknown>
  website?: { gaps?: Record<string, number>; [key: string]: unknown }
  score?: { factors?: Record<string, { score?: number }>; [key: string]: unknown }
  [key: string]: unknown
}

const WEIGHTS = { domain_authority: 25, backlinks: 25, content_depth: 20, topical_authority: 15, technical_seo: 10, eeat: 5 }
type Factors = Record<keyof typeof WEIGHTS, { weight: number; score: number | null }>

/** Weighted average of the factors that have a score. One that could not be measured is left
 *  out, never counted as 0 or as a typical value. */
function computeOverallScore(factors: Factors): number {
  const known = Object.values(factors).flatMap(f => f.score === null ? [] : [{ weight: f.weight, score: f.score }])
  const weight = known.reduce((sum, f) => sum + f.weight, 0)
  return weight ? Math.round(known.reduce((sum, f) => sum + f.weight * f.score, 0) / weight) : 0
}

const average = (values: Array<number | null | undefined>): number | null => {
  const known = values.filter((v): v is number => typeof v === 'number')
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null
}

function labelForScore(overall: number): string {
  if (overall <= 20) return 'Very Unlikely'
  if (overall <= 40) return 'Difficult'
  if (overall <= 60) return 'Possible'
  if (overall <= 80) return 'Strong Opportunity'
  return 'Highly Likely'
}


// Same log-scale the Gaps tab already uses client-side to turn a raw referring-
// domain count into a 0-100 score for the competitor-avg bar (client.tsx
// compScoreFor.backlinks) — mirrored here so the user's own bar is computed with
// the identical methodology instead of being the model's independent 0-100 guess.
function scaleRdToScore(rd: number): number {
  return Math.min(100, Math.round(Math.log10(Math.max(2, rd)) * 26))
}

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    const user = await requireAuth('ranking-engine')
    clerkId = user.clerkId
    charged = user.userId
    const { keyword, domain, country, goal } = await req.json()
    if (!keyword || !domain || !country || !goal) {
      throw new AuthError(400, 'keyword, domain, country and goal are required')
    }

    const targetLocation = COUNTRY_TO_LOCATION[country] ?? 'US'
    const [serpResult, metricsMap, { metrics: own }, intentMap, realRelated] = await Promise.all([
      getTopSerpResults(keyword, targetLocation, 'desktop', 10).catch(() => null),
      getKeywordMetrics([keyword], targetLocation).catch(() => null),
      metrics.getDomainMetrics(domain, { fields: ['domainRating', 'referringDomains'] }),
      getSearchIntent([keyword], targetLocation).catch(() => null),
      getRelatedKeywords(keyword, targetLocation, 6).catch(() => null),
    ])
    const measured = metricsMap?.get(keyword)
    const serp = serpResult?.items ?? []
    const intent = intentMap?.get(keyword) ?? null
    const related = realRelated ?? []

    // With none of it there is only the model's opinion, which is not what was paid for.
    if (!serpResult && measured?.searchVolume == null && measured?.difficulty == null) {
      throw new AuthError(503, 'Keyword and ranking data are temporarily unavailable from our data provider, so nothing was analyzed. You have not been charged for this run. Please try again later.')
    }

    const facts = [
      serp.length ? `Current top ${serp.length} Google results: ${serp.map(r => r.domain).join(', ')}` : null,
      serpResult?.features.length ? `SERP features: ${serpResult.features.join(', ')}` : null,
      measured?.searchVolume != null ? `Monthly search volume: ${measured.searchVolume}` : null,
      measured?.difficulty != null ? `Keyword difficulty: ${measured.difficulty}/100` : null,
      measured?.cpc != null ? `CPC: $${measured.cpc}` : null,
      measured?.trend ? `Search trend (last 3 months vs prior 3): ${measured.trend}` : null,
      own.domainRating.value !== null ? `Domain score of ${domain}, 0-100: ${own.domainRating.value}` : null,
      own.referringDomains.value !== null ? `Sites linking to ${domain}: ${own.referringDomains.value}` : null,
      intent ? `Search intent: ${intent}` : null,
      related.length ? `Related keywords: ${related.map(r => r.keyword).join(', ')}` : null,
    ].filter(Boolean).join('\n')

    // PSI gets a much shorter timeout than its 45s default so a slow Lighthouse run can't
    // dominate this route; without it the technical score is "not available".
    const [raw, ratings, pages, psi] = await Promise.all([
      callLLM(
        SYSTEM,
        `Keyword: ${keyword}\nDomain: ${domain}\nCountry: ${country}\nGoal: ${goal}\n\nMeasured figures:\n${facts}`,
        2500,
        'claude-sonnet-4-6'
      ),
      metrics.getBulkDomainMetrics(serp.map(r => r.domain)),
      crawlCompetitorPages(serp.map(r => r.url).filter(Boolean)),
      fetchPSIMetrics(`https://${domain}`, 20000),
    ])
    const ai = extractJSON<ModelResult>(raw)
    const opinion = (key: string): number | null => {
      const v = ai.score?.factors?.[key]?.score
      return typeof v === 'number' ? v : null
    }

    const technical = psi?.performanceScore ?? null
    const backlinkScore = own.referringDomains.value === null ? null : scaleRdToScore(own.referringDomains.value)
    const factors: Factors = {
      domain_authority: { weight: WEIGHTS.domain_authority, score: own.domainRating.value },
      backlinks: { weight: WEIGHTS.backlinks, score: backlinkScore },
      content_depth: { weight: WEIGHTS.content_depth, score: opinion('content_depth') },
      topical_authority: { weight: WEIGHTS.topical_authority, score: opinion('topical_authority') },
      technical_seo: { weight: WEIGHTS.technical_seo, score: technical },
      eeat: { weight: WEIGHTS.eeat, score: opinion('eeat') },
    }
    const overall = computeOverallScore(factors)

    const top = serp.map(r => ({
      domain: r.domain,
      position: r.rank,
      url: r.url,
      rating: ratings.get(r.domain)!.domainRating as Metric,
      referringDomains: ratings.get(r.domain)!.referringDomains as Metric,
      words: pages.get(r.url)?.words ?? null,
    }))
    const avgRating = average(top.map(t => t.rating.value))
    const avgReferringDomains = average(top.map(t => t.referringDomains.value))
    const gap = (mine: number | null, theirs: number | null) => mine === null || theirs === null ? null : mine - theirs

    const crawled = [...pages.values()]
    const dates = crawled.flatMap(s => s.lastUpdated ? [s.lastUpdated] : [])
    const sixMonthsAgo = Date.now() - 1000 * 60 * 60 * 24 * 182
    const recent = dates.filter(d => Date.parse(d) >= sixMonthsAgo).length

    const result = {
      ...ai,
      keyword: {
        ...ai.keyword,
        volume: measured?.searchVolume ?? null,
        difficulty: measured?.difficulty ?? null,
        cpc: measured?.cpc ?? null,
        trend: measured?.trend ?? null,
        intent,
        serp_features: serpResult ? serpResult.features : null,
        related: related.map(r => ({ kw: r.keyword, vol: r.volume, diff: r.difficulty })),
      },
      competitors: {
        // Averages of the measured rows only.
        avg_rating: avgRating,
        avg_rd: avgReferringDomains,
        avg_words: average(top.map(t => t.words)),
        freshness: dates.length ? `${recent} of ${dates.length} checked competitors updated within 6 months` : null,
        schema_types: crawled.length ? [...new Set(crawled.flatMap(s => s.schemaTypes))] : null,
        top,
      },
      website: {
        ...ai.website,
        rating: own.domainRating,
        referring_domains: own.referringDomains,
        backlink_score: backlinkScore,
        technical_score: technical,
        gaps: {
          authority: gap(own.domainRating.value, avgRating),
          backlinks: gap(own.referringDomains.value, avgReferringDomains),
          content: ai.website?.gaps?.content ?? null,
          topical: ai.website?.gaps?.topical ?? null,
        },
      },
      score: { ...ai.score, factors, overall, label: labelForScore(overall) },
    }

    // Analytics: awaited but fully isolated — a PostHog failure never surfaces to the user
    await trackToolRun(user, 'ranking-engine').catch(() => {})

    return apiSuccess({ ...result, userPlan: user.plan })
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'ranking-engine')

    await captureServerException(clerkId, e, { route: '/api/ranking-engine' })
    return apiError(e)
  }
}

async function trackToolRun(user: AuthedUser, toolName: string): Promise<void> {
  // Sum usage across all months to determine if this is the user's first-ever tool run.
  // requireAuth already incremented the counter before the AI call, so totalRuns === 1
  // means this is the very first successful call this user has ever made.
  const agg = await prisma.usage.aggregate({
    where: { userId: user.userId },
    _sum: { count: true },
  })
  const totalRuns = agg._sum.count ?? 0
  const isFirst = totalRuns === 1

  await captureServerEvent(user.clerkId, 'tool_run_completed', {
    tool_name: toolName,
    $set: { plan: user.plan },
  })

  if (isFirst) {
    await captureServerEvent(user.clerkId, 'first_tool_run', {
      tool_name: toolName,
      is_first_ever_run: true,
      $set: { activated: true, plan: user.plan },
    })
  }
}
