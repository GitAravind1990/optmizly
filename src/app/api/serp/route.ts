import { NextRequest } from 'next/server'
import { requireAuth, refundUsage, AuthError } from '@/lib/auth'
import { callLLM, extractJSON } from '@/lib/llm'
import { apiError, apiSuccess } from '@/lib/api'
import { captureServerException } from '@/lib/posthog-server'
import { getTopSerpResults } from '@/lib/dataforseo'
import { metrics } from '@/lib/metrics'
import { crawlCompetitorPages } from '@/lib/competitor-crawl'

type ModelCompetitor = { url?: string; page_type?: string; eeat?: string }

const sameUrl = (a = '', b = '') => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')

export const runtime = 'nodejs'
export const maxDuration = 60

// Was previously an Apify Google Search Scraper call gated on APIFY_API_TOKEN —
// that env var was never configured in production (confirmed via `vercel env ls`),
// so this always silently returned [] and every "competitor" (including their
// URLs) was 100% model-fabricated, with no indication to the user. Replaced with
// the same proven, already-paid-for DataForSEO SERP endpoint every other real-data
// tool in this codebase uses (Ranking Engine, Content Gap grounding, etc.).
async function fetchRealSERP(
  keyword: string,
  city?: string,
  countryCode: string = 'us'
): Promise<Array<{ url: string; domain: string; position: number }>> {
  const searchQuery = city ? `${keyword} ${city}` : keyword
  const targetLocation = countryCode.toUpperCase()
  const result = await getTopSerpResults(searchQuery, targetLocation, 'desktop', 10).catch(() => null)
  // Refused rather than estimated: without the real results every competitor in the audit would
  // be the model's guess. An empty result is different, that is Google having nothing to show.
  if (!result) {
    throw new AuthError(503, 'Google results are temporarily unavailable from our data provider, so the audit was not run. Your credits were returned. Please try again later.')
  }
  return result.items.map(i => ({ url: i.url, domain: i.domain, position: i.rank }))
}

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    const user = await requireAuth('serp')
    clerkId = user.clerkId
    charged = user.userId
    const { url, keyword, position, biztype, city, countryCode } = await req.json()

    if (!url || !keyword) throw new AuthError(400, 'URL and keyword are required')

    const realSerpData = await fetchRealSERP(keyword, city, countryCode || 'us')
    const serpContext = realSerpData.length > 0 
     ? `\n\nREAL GOOGLE SERP TOP 5 URLS (use these exactly):\n${realSerpData.slice(0, 5).map(r => `${r.position}. ${r.domain}${r.url ? ` — ${r.url}` : ""}`).join('\n')}`
      : '\n\nGoogle returned no results for this keyword. Return [] for "competitors" and "competitor_explanations", and never invent a competitor.'

    const ctx = `URL:${url} | Keyword:"${keyword}" | Position:#${position || '?'} | Biz:${biztype || 'business'}${city ? ` | City:${city}` : ''}${serpContext}`

    const sys1 = `SEO strategist. Return ONLY valid JSON. CRITICAL: Use the REAL SERP URLs provided above as the actual competitors. Do NOT make up URLs. Context: ${ctx}.
{"serp_overview":{"dominant_types":[""],"serp_features":[""],"competition_level":"medium","ymyl":false},"competitors":[{"rank":1,"url":"","page_type":"","local_signals":"medium","eeat":"medium"}],"root_causes":[{"dimension":"","diagnosis":"","severity":"high"}],"competitor_explanations":[{"rank":1,"url":"","page_type_model":"root_domain|subdirectory|directory_listicle|local_native|national_chain","why_they_rank":"","gap_to_close":""}],"gap_scores":{"target":{"local_signals":0,"content_depth":0,"eeat":0,"technical_health":0,"brand_authority":0},"competitor1":{"name":"","local_signals":0,"content_depth":0,"eeat":0,"technical_health":0,"brand_authority":0},"competitor2":{"name":"","local_signals":0,"content_depth":0,"eeat":0,"technical_health":0,"brand_authority":0},"competitor3":{"name":"","local_signals":0,"content_depth":0,"eeat":0,"technical_health":0,"brand_authority":0}}}
Rules: Use the EXACT URLs from the real SERP data above. 5 competitors from the actual SERP. 4 root_causes. gap scores 1-10. Strings max 12 words. Never state a figure for authority, backlinks, traffic or word count: those are measured separately.`

    const sys2 = `SEO recovery strategist. Return ONLY valid JSON. Context: ${ctx}.
{"action_plan":{"phase1":[{"task":"","why":"","effort":"2hrs","impact":"high","priority":"critical"}],"phase2":[{"task":"","why":"","effort":"3days","impact":"high","priority":"high"}],"phase3":[{"task":"","why":"","effort":"2wks","impact":"high","priority":"medium"}]},"rank_projection":[{"month":"Mo 1","position":0},{"month":"Mo 2","position":0},{"month":"Mo 3","position":0},{"month":"Mo 4","position":0},{"month":"Mo 5","position":0},{"month":"Mo 6","position":0}],"structural_recommendation":{"title":"","detail":"","tradeoffs":""}}
Rules: phase1=3 tasks (weeks 1-4), phase2=3 tasks (weeks 5-10), phase3=3 tasks (weeks 11-20). Realistic rank projection.`

    const top = realSerpData.slice(0, 5)
    const [r1, r2, ratings, pages] = await Promise.all([
      callLLM(sys1, `SERP audit for: ${url} targeting "${keyword}"`, 4000, 'claude-sonnet-4-6'),
      callLLM(sys2, `Recovery plan for: ${url} targeting "${keyword}"`, 2000, 'claude-sonnet-4-6'),
      metrics.getBulkDomainMetrics(top.map(r => r.domain), ['domainRating']),
      crawlCompetitorPages(top.map(r => r.url).filter(Boolean)),
    ])

    const audit = extractJSON<{ competitors?: ModelCompetitor[]; gap_scores?: unknown; [key: string]: unknown }>(r1)
    const result = {
      ...audit,
      ...extractJSON(r2),
      // The list is Google's. The model only adds its opinion to a page it was given.
      competitors: top.map(r => {
        const ai = audit.competitors?.find(c => sameUrl(c.url, r.url))
        return {
          rank: r.position, url: r.url,
          rating: ratings.get(r.domain)!.domainRating,
          words: pages.get(r.url)?.words ?? null,
          page_type: ai?.page_type ?? null, eeat: ai?.eeat ?? null,
        }
      }),
      // Scores against competitors nobody found would be scores against invented ones.
      gap_scores: top.length ? audit.gap_scores : undefined,
      _real_serp: realSerpData,
      _meta: { url, keyword, position, city, has_real_data: realSerpData.length > 0 },
      plan: user.plan,
    }

    return apiSuccess(result)
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'serp')

    await captureServerException(clerkId, e, { route: '/api/serp' })
    return apiError(e)
  }
}