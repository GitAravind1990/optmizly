// A lookup that failed is not a finding. These cover every place the two could be confused,
// and that a run which found nothing out gives the credits back.
import { beforeEach, expect, it, vi } from 'vitest'

const vendor = vi.hoisted(() => ({
  getOrganicRank: vi.fn(), getLocalPackRank: vi.fn(), getTopSerpResults: vi.fn(),
  resolveBusinessCoordinates: vi.fn(),
}))
const prisma = vi.hoisted(() => ({
  client: { findUnique: vi.fn() },
  clientReport: { findFirst: vi.fn(), create: vi.fn() },
  rankTrackingProject: { findUnique: vi.fn(), update: vi.fn() },
  rankTrackingKeyword: { update: vi.fn() },
  rankHistory: { upsert: vi.fn() }, rankAlert: { createMany: vi.fn() },
  localSEOLocation: { findUnique: vi.fn() }, localRankHistory: { findMany: vi.fn(), upsert: vi.fn() },
  localKeywordRank: { update: vi.fn() }, localSEOTask: { createMany: vi.fn() },
  keywordListProject: { findUnique: vi.fn() },
  keywordResearchResult: { findMany: vi.fn(), update: vi.fn(), count: vi.fn() },
}))
const llm = vi.hoisted(() => vi.fn())
const billing = vi.hoisted(() => ({ charged: 0, refunded: 0 }))

vi.mock('@/lib/dataforseo', () => ({
  ...vendor, isDataForSEOConfigured: () => true,
  settledOrNull: (r: PromiseSettledResult<unknown>) => (r.status === 'fulfilled' ? r.value : null),
}))
vi.mock('@/lib/prisma', () => ({ prisma }))
vi.mock('@/lib/llm', () => ({ callLLM: llm, extractJSON: JSON.parse }))
vi.mock('@/lib/rank-history', () => ({ rankNDaysAgo: async () => null }))
vi.mock('@/lib/metrics', async () => {
  const { openWebNinja } = await import('@/lib/metrics/providers/stub')
  return { metrics: openWebNinja } // answers "not available" to everything
})
vi.mock('@/lib/posthog-server', () => ({ captureServerException: async () => {} }))
vi.mock('@/lib/auth', () => {
  const user = { userId: 'u', clerkId: 'c', plan: 'AGENCY' }
  return {
    AuthError: class extends Error { constructor(public status: number, m: string) { super(m) } },
    requireAuth: async () => { billing.charged++; return user },
    refundUsage: async () => { billing.refunded++ },
    requireToolAccess: async () => user,
    assertQuotaAvailable: async () => {},
  }
})
vi.mock('@/lib/api', () => ({
  apiSuccess: (b: unknown) => Response.json(b),
  apiError: (e: Error & { status?: number }) => Response.json({ error: e.message }, { status: e.status ?? 500 }),
}))

import { POST as geogrid } from '@/app/api/tools/geogrid/route'
import { POST as report } from '@/app/api/agency/reports/generate/route'
import { POST as rankCheck } from '@/app/api/tools/rank-tracker/[projectId]/check/route'
import { POST as localCheck } from '@/app/api/tools/local-seo/check-rankings/route'
import { POST as serpCheck } from '@/app/api/tools/keyword-tool/[projectId]/serp-check/route'
import { POST as serpAudit } from '@/app/api/serp/route'
import { describePoint, getGridStats } from '@/lib/geogrid'

type Route = (req: never, ctx: never) => Promise<Response>
const call = async (route: unknown, body: object = {}) => {
  const res = await (route as Route)(
    new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }) as never,
    { params: Promise.resolve({ projectId: 'p' }) } as never,
  )
  return { status: res.status, body: await res.json() }
}
const refundedInFull = () => expect(billing).toEqual({ charged: 1, refunded: 1 })
const notRanked = { found: false, rank: null, url: null }

beforeEach(() => {
  vi.resetAllMocks()
  billing.charged = billing.refunded = 0
  for (const f of Object.values(vendor)) f.mockResolvedValue(null)
  llm.mockResolvedValue('A summary.')
  prisma.clientReport.create.mockResolvedValue({ id: 'r' })
})

const grid = (batchIndex: number, gridSize = 5) =>
  call(geogrid, { businessName: 'Acme', keyword: 'plumber', centerLat: 1, centerLng: 1, gridSize, batchIndex })

it('geogrid stops, uncharged, when a whole batch fails', async () => {
  expect((await grid(0)).status).toBe(503)
  expect(billing.charged).toBe(0)
})

it('geogrid marks a failed point and leaves a real miss alone', async () => {
  vendor.getLocalPackRank.mockResolvedValueOnce({ found: true, rank: 2 }).mockResolvedValueOnce({ found: false, rank: null })
  const { body } = await grid(0)
  expect(body.ranks[0]).toMatchObject({ rank: 2 })
  expect(body.ranks[1].rank).toBeNull()
  expect(body.ranks[1].unchecked).toBeUndefined()
  expect(body.ranks[2]).toMatchObject({ rank: null, unchecked: true })
})

it('geogrid keeps a finished map when only its short last batch fails', async () => {
  const { status, body } = await grid(2)
  expect(status).toBe(200)
  expect(body.ranks).toHaveLength(5)
  expect(body.ranks.every((r: { unchecked?: boolean }) => r.unchecked)).toBe(true)
  expect(billing).toEqual({ charged: 1, refunded: 0 })
})

it('geogrid percentages ignore points nobody checked', () => {
  const p = { lat: 0, lng: 0, row: 0, col: 0 }
  const s = getGridStats([{ ...p, rank: 1 }, { ...p, rank: null }, { ...p, rank: null, unchecked: true }, { ...p, rank: null, unchecked: true }])
  expect(s).toMatchObject({ topThreePercent: 50, topTenPercent: 50, totalPoints: 4, uncheckedPoints: 2 })
  expect(describePoint({ rank: null, unchecked: true }).title).toBe('Could not be checked')
  expect(describePoint({ rank: null }).title).toBe('Not in top 20')
})

const makeReport = async (keywords: string[]) => {
  prisma.client.findUnique.mockResolvedValue({
    id: 'c', agencyId: 'u', name: 'Bakery', website: 'b.com', brandColor: '#000', trackKeywords: JSON.stringify(keywords),
  })
  const res = await call(report, { clientId: 'c', month: 1, year: 2027 })
  return { ...res, html: prisma.clientReport.create.mock.calls[0]?.[0].data.reportHtml as string, prompt: llm.mock.calls[0]?.[1] as string }
}

it('client report is not created when no ranking could be checked', async () => {
  expect((await makeReport(['a', 'b'])).status).toBe(503)
  expect(prisma.clientReport.create).not.toHaveBeenCalled()
  expect(llm).not.toHaveBeenCalled()
  refundedInFull()
})

it('client report says which keywords were not checked, to the reader and the model', async () => {
  vendor.getOrganicRank.mockResolvedValueOnce(notRanked)
  const { status, html, prompt } = await makeReport(['a', 'b', 'c'])
  expect(status).toBe(200)
  for (const text of [html, prompt]) {
    expect(text).toContain('2 of 3 tracked keywords could not be checked this time. None of the others ranked in the top 100.')
    expect(text).not.toContain('No tracked keywords ranked')
  }
  expect(html).toContain('not available this time')
  expect(html).not.toContain('first report')
})

it('client report adds a note beside real rankings', async () => {
  vendor.getOrganicRank.mockResolvedValueOnce({ found: true, rank: 4, url: null })
  expect((await makeReport(['a', 'b'])).html).toContain('1 of 2 tracked keywords could not be checked')
})

it('client report still says so when every keyword was checked and none ranked', async () => {
  vendor.getOrganicRank.mockResolvedValue(notRanked)
  expect((await makeReport(['a'])).html).toContain('No tracked keywords ranked in the top 100 this period')
})

it('rank tracker changes nothing and refunds when every lookup fails', async () => {
  prisma.rankTrackingProject.findUnique.mockResolvedValue({ userId: 'u', domain: 'a.com', keywords: [{ id: '1', keyword: 'a', currentRank: 3 }] })
  expect((await call(rankCheck)).status).toBe(503)
  expect(prisma.rankTrackingKeyword.update).not.toHaveBeenCalled()
  expect(prisma.rankAlert.createMany).not.toHaveBeenCalled()
  expect(prisma.rankTrackingProject.update).not.toHaveBeenCalled()
  refundedInFull()
})

it('multi-location SEO changes nothing and refunds when every lookup fails', async () => {
  vendor.resolveBusinessCoordinates.mockResolvedValue({ ok: true, coords: { lat: 1, lng: 1 } })
  prisma.localSEOLocation.findUnique.mockResolvedValue({ id: 'l', name: 'A', city: 'B', account: { userId: 'u' }, keywords: [{ id: '1', keyword: 'a', currentRank: 1 }] })
  prisma.localRankHistory.findMany.mockResolvedValue([])
  expect((await call(localCheck, { locationId: 'l' })).status).toBe(503)
  expect(prisma.localKeywordRank.update).not.toHaveBeenCalled()
  refundedInFull()
})

it('keyword SERP check refunds when it checked nothing', async () => {
  prisma.keywordListProject.findUnique.mockResolvedValue({ userId: 'u', targetLocation: 'US' })
  prisma.keywordResearchResult.findMany.mockResolvedValue([{ id: '1', keyword: 'a' }])
  expect((await call(serpCheck)).status).toBe(503)
  refundedInFull()
})

it('SERP audit refuses to guess competitors when the lookup failed', async () => {
  expect((await call(serpAudit, { url: 'a.com', keyword: 'a' })).status).toBe(503)
  expect(llm).not.toHaveBeenCalled()
  refundedInFull()
})

it('gives up on a vendor that never answers', async () => {
  const real = await vi.importActual<typeof import('@/lib/dataforseo')>('@/lib/dataforseo')
  vi.stubEnv('DATAFORSEO_LOGIN', 'x'); vi.stubEnv('DATAFORSEO_PASSWORD', 'x')
  const limits: number[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { limits.push(ms); return AbortSignal.abort() })
  vi.stubGlobal('fetch', (_: string, init: RequestInit) =>
    init.signal?.aborted ? Promise.reject(new Error('timed out')) : new Promise(() => {}))
  expect(await real.getOrganicRank('a', 'a.com', 'US', 'desktop')).toBeNull()
  expect(await real.getTopSerpResults('a', 'US', 'desktop')).toBeNull()
  expect(await real.getLocalPackRank('a', { lat: 1, lng: 1 }, 'A')).toBeNull()
  expect(await real.getAiModeAnswer('a')).toBeNull()
  expect(await real.getAiOverviewAnswer('a')).toBeNull()
  expect(await real.resolveBusinessCoordinates('a', 'b', 'TX')).toMatchObject({ reason: 'upstream' })
  expect(limits).toEqual([40_000, 30_000, 30_000, 45_000, 45_000, 20_000])
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks()
})
