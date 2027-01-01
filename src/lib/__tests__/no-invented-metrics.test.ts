// The model is told not to state a measurable figure. These check what happens when it does
// anyway, and when the vendor answers nothing: the figure must be "not available", never the
// model's, and a run with nothing behind it must be refunded.
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  fail: {} as Record<string, string>, llm: vi.fn(), refund: vi.fn(),
  serp: vi.fn(), keywords: vi.fn(), saved: vi.fn(),
}))

const ANSWERS: Record<string, unknown> = {
  '_labs/status': { google: { date_update: '2026-12-29' } },
  'backlinks/summary': { rank: 50, backlinks: 32_000_000_000, referring_domains: 100, referring_ips: 90, referring_links_attributes: { nofollow: 7 } },
  bulk_ranks: { items: [{ target: 'rival.com', rank: 70 }, { target: 'unknown.com', rank: 0 }] },
  bulk_referring_domains: { items: [{ target: 'rival.com', referring_domains: 900 }] },
}
vi.mock('@/lib/dataforseo', async original => ({
  ...(await original<object>()),
  isDataForSEOConfigured: () => true,
  getTopSerpResults: h.serp, getKeywordMetrics: h.keywords,
  getSearchIntent: async () => new Map(), getRelatedKeywords: async () => null,
  callDataForSEO: async (path: string) => {
    const key = Object.keys(ANSWERS).find(k => path.includes(k))!
    const reason = h.fail[key] ?? h.fail.all
    return reason ? { ok: false, reason, detail: '', costUsd: 0 } : { ok: true, result: ANSWERS[key], costUsd: 0 }
  },
}))
// A fresh cache each time, so one test's answers cannot stand in for the next one's.
vi.mock('@/lib/metrics', async () => {
  const { createDataForSEO } = await import('@/lib/metrics/providers/dataforseo')
  const { createCache, memoryStore } = await import('@/lib/metrics/cache')
  const { callDataForSEO } = await import('@/lib/dataforseo')
  const fresh = () => createDataForSEO(callDataForSEO, createCache(memoryStore()), () => true)
  return { metrics: new Proxy({}, { get: (_, name) => (fresh() as unknown as Record<string | symbol, unknown>)[name] }) }
})
vi.mock('@/lib/llm', async original => ({ ...(await original<object>()), callLLM: h.llm }))
vi.mock('@/lib/auth', () => ({
  AuthError: class AuthError extends Error { constructor(public status: number, m: string) { super(m) } },
  requireAuth: async () => ({ userId: 'u', clerkId: 'c', plan: 'AGENCY' }), refundUsage: h.refund,
}))
vi.mock('@/lib/prisma', () => {
  const create = async (a: { data: object }) => { h.saved(a.data); return { id: 'new', opportunities: [], ...a.data } }
  return { prisma: {
    usage: { aggregate: async () => ({ _sum: { count: 5 } }) },
    backlinkDomainAnalysis: { create }, backlinkProject: { create }, contentIdea: { create }, contentIdeaProject: { create },
  } }
})
vi.mock('@/lib/posthog-server', () => ({ captureServerException: async () => {}, captureServerEvent: async () => {} }))
vi.mock('@/lib/competitor-crawl', () => ({ crawlCompetitorPages: async () => new Map() }))
vi.mock('@/lib/seo-audit/psi', () => ({ fetchPSIMetrics: async () => null }))

import { POST as ranking } from '@/app/api/ranking-engine/route'
import { POST as serpAudit } from '@/app/api/serp/route'
import { POST as domainAnalysis } from '@/app/api/tools/backlinks/domain-analysis/route'
import { POST as planner } from '@/app/api/tools/backlinks/route'
import { POST as ideas } from '@/app/api/tools/content-ideas/generate/route'
import { readBacklinks, type BacklinkRow } from '../backlink-report'
import { readIdea } from '../content-idea'
import { auditRating } from '../seo-audit/rating'

const call = async (route: (r: never) => Promise<Response>, body: object) => {
  const res = await route(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }) as never)
  return { status: res.status, body: await res.json() }
}
const page = (domain: string, rank: number) => ({ domain, url: `https://${domain}/a`, rank })
const INVENTED = 987654

beforeEach(() => {
  vi.clearAllMocks()
  h.fail = {}
  h.serp.mockResolvedValue({ items: [page('rival.com', 1), page('unknown.com', 2)], features: [] })
  h.keywords.mockResolvedValue(new Map([['k', { searchVolume: 500, difficulty: null, cpc: null, trend: null }]]))
})

const rankingBody = { keyword: 'k', domain: 'mine.com', country: 'United States', goal: 'Top 10' }
const rankingReply = JSON.stringify({
  keyword: { volume: INVENTED, difficulty: INVENTED, cpc: `$${INVENTED}`, clusters: [] },
  competitors: { avg_da: INVENTED, top: [{ domain: 'made-up.com', da: INVENTED, rd: INVENTED }] },
  website: { content_score: 40, topical_score: 40, eeat_score: 40, technical_score: INVENTED, gaps: { content: -5, topical: -5, authority: INVENTED } },
  score: { overall: INVENTED, factors: { domain_authority: { weight: 25, score: INVENTED }, content_depth: { score: 40 }, topical_authority: { score: 40 }, eeat: { score: 40 } } },
})

it('ranking engine keeps measured figures and drops every invented one', async () => {
  h.llm.mockResolvedValue(rankingReply)
  const { status, body } = await call(ranking, rankingBody)
  expect(status).toBe(200)
  expect(JSON.stringify({ ...body, website: { ...body.website } })).not.toContain('made-up.com')
  expect(JSON.stringify([body.keyword, body.competitors, body.score, body.website.gaps, body.website.technical_score])).not.toContain(String(INVENTED))
  expect(body.keyword).toMatchObject({ volume: 500, difficulty: null, cpc: null })
  expect(body.competitors.top.map((t: { rating: { value: number | null } }) => t.rating.value)).toEqual([70, null])
  expect(body.competitors.avg_rating).toBe(70) // the unrated one is not averaged in
  expect(body.website.gaps).toMatchObject({ authority: -20, backlinks: -800 })
})

it('ranking engine leaves unmeasured factors out of the score, not at zero', async () => {
  h.llm.mockResolvedValue(rankingReply)
  h.fail = { all: 'timeout' }
  const { body } = await call(ranking, rankingBody)
  expect(body.score.factors.domain_authority.score).toBeNull()
  expect(body.score.factors.backlinks.score).toBeNull()
  expect(body.score.overall).toBe(40)
  expect(body.website.rating).toMatchObject({ value: null, reason: 'timeout' })
  expect(body.website.gaps).toMatchObject({ authority: null, backlinks: null })
})

it('ranking engine refunds when neither the results nor the keyword could be looked up', async () => {
  h.serp.mockResolvedValue(null); h.keywords.mockResolvedValue(new Map())
  expect((await call(ranking, rankingBody)).status).toBe(503)
  expect(h.llm).not.toHaveBeenCalled()
  expect(h.refund).toHaveBeenCalledTimes(1)
})

it('SERP audit lists only the pages Google returned, with measured scores', async () => {
  h.llm.mockResolvedValue(JSON.stringify({ competitors: [
    { url: 'https://rival.com/a/', page_type: 'guide', authority: 'high', word_count: INVENTED }, { url: 'https://made-up.com' },
  ] }))
  const { body } = await call(serpAudit, { url: 'mine.com', keyword: 'k' })
  expect(body.competitors).toMatchObject([
    { rank: 1, url: 'https://rival.com/a', page_type: 'guide', rating: { value: 70 }, words: null },
    { rank: 2, url: 'https://unknown.com/a', page_type: null, rating: { value: null, reason: 'no_data' } },
  ])
  expect(JSON.stringify(body.competitors)).not.toMatch(/made-up|987654|"high"/)
})

it('SERP audit invents no competitors when Google has none', async () => {
  h.serp.mockResolvedValue({ items: [], features: [] })
  h.llm.mockResolvedValue(JSON.stringify({ competitors: [{ url: 'https://made-up.com' }], gap_scores: { competitor1: { name: 'made-up' } } }))
  const { body } = await call(serpAudit, { url: 'mine.com', keyword: 'k' })
  expect(body.competitors).toEqual([])
  expect(body.gap_scores).toBeUndefined()
})

const row = (over: Partial<BacklinkRow> = {}): BacklinkRow => ({
  id: 'a', domain: 'a.com', createdAt: '2026-10-05T00:00:00Z', backlinksTotal: BigInt(0), nofollowLinks: BigInt(0), referringDomains: 0,
  referringIPs: 0, brokenBacklinks: 0, spamScore: 0, authorityScore: null, oprScore: 0, topBacklinks: '[]', ...over,
})

it('domain analysis stores what was measured and reads it back unchanged', async () => {
  expect((await call(domainAnalysis, { domain: 'https://www.big.com/x' })).status).toBe(200)
  const r = readBacklinks(row(h.saved.mock.calls[0][0]))
  expect(r.metrics).toMatchObject({ backlinks: { value: 32_000_000_000 }, domainRating: { value: 50 } })
  expect(r.profile).toMatchObject({ nofollowLinks: { value: 7 }, brokenBacklinks: { value: null, reason: 'no_data' } })
  expect(r.ratingScale).toBe('current')
})

it('domain analysis saves nothing and refunds when the lookup fails', async () => {
  h.fail = { all: 'daily_cap' }
  const { status, body } = await call(domainAnalysis, { domain: 'a.com' })
  expect(status).toBe(503)
  expect(body.error).toMatch(/not been charged/)
  expect(h.saved).not.toHaveBeenCalled()
  expect(h.refund).toHaveBeenCalledTimes(1)
})

it('old domain analyses read a stored 0 as missing and keep their own scale', () => {
  expect(readBacklinks(row()).metrics.referringDomains).toMatchObject({ value: null, reason: 'not_measured' })
  expect(readBacklinks(row({ authorityScore: 40 }))).toMatchObject({ ratingScale: 'earlier-100', metrics: { domainRating: { value: 40 } } })
  expect(readBacklinks(row({ oprScore: 6.3 }))).toMatchObject({ ratingScale: 'earlier-10', metrics: { domainRating: { value: 6.3, source: 'OpenPageRank' } } })
})

const plan = { name: 'n', domain: 'mine.com', niche: 'seo', targetKeywords: ['k'] }
const planReply = JSON.stringify({ opportunities: [
  { site_name: 'Rival', site_url: 'rival.com', domain_authority: 'high' }, { site_name: 'Fake', site_url: 'unknown.com' },
] })

it('outreach planner keeps only sites with a measured score, and bands them by it', async () => {
  h.llm.mockResolvedValue(planReply)
  expect((await call(planner, plan)).status).toBe(200)
  expect(h.saved.mock.calls[0][0].opportunities.create).toMatchObject([{ siteName: 'Rival', domainAuthority: 'medium' }])
})

it('outreach planner refunds rather than list sites nobody could check', async () => {
  h.llm.mockResolvedValue(planReply)
  h.fail = { all: 'timeout' }
  expect((await call(planner, plan)).status).toBe(503)
  expect(h.saved).not.toHaveBeenCalled()
  expect(h.refund).toHaveBeenCalledTimes(1)
})

it('content ideas carry no number for a keyword that was not measured', async () => {
  h.llm.mockResolvedValue(JSON.stringify([
    { title: 'A', primaryKeyword: 'k' }, { title: 'B', primaryKeyword: 'other', searchVolume: INVENTED, difficulty: 35, cpc: 2 },
  ]))
  const { body } = await call(ideas, { seedKeywords: ['k'], industry: 'i', targetAudience: 't' })
  expect(body.ideas).toMatchObject([{ searchVolume: 500, difficulty: null }, { searchVolume: null, difficulty: null, cpc: null }])
  // An idea stored before this, with the model's guess in it.
  expect(readIdea({ searchVolume: 2400, difficulty: 35, cpc: 1.5, metricsReal: false })).toMatchObject({ searchVolume: null, difficulty: null, cpc: null })
})

it('audits print a score on the scale it was recorded in', () => {
  expect(auditRating({ authorityScore: 40 })).toEqual({ value: '40/100', note: 'earlier scale, not comparable with newer audits' })
  expect(auditRating({ oprScore: 6.32 })?.value).toBe('6.3/10')
  expect(auditRating({ domainRating: { value: null, asOf: null, reason: 'timeout', source: 'DataForSEO', scope: null, estimated: true } })?.value).toBe('Not available')
  expect(auditRating({})).toBeNull()
})
