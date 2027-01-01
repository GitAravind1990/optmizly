import { beforeEach, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ run: vi.fn(), rows: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { aiVisibilityRun: { findFirst: db.run }, gscQueryRow: { findMany: db.rows } } }))
vi.mock('@/lib/auth', () => ({
  AuthError: class extends Error { constructor(public status: number, m: string) { super(m) } },
  // No requireAuth here on purpose: this route must never charge, and calling it would throw.
  requireToolAccess: async () => ({ userId: 'u' }),
}))
vi.mock('@/lib/api', () => ({
  apiSuccess: (b: unknown) => Response.json(b),
  apiError: (e: Error & { status?: number }) => Response.json({}, { status: e.status ?? 500 }),
}))
import { GET } from '@/app/api/tools/ai-visibility/ranks/route'

const get = async () => { const r = await GET(new Request('https://x.test/?id=r') as never); return { status: r.status, body: await r.json() } }
const run = { domain: 'https://www.me.com', promptSource: 'search-console', createdAt: new Date('2027-01-01'), detail: JSON.stringify({ outcomes: [{ prompt: 'a' }] }) }
beforeEach(() => { vi.clearAllMocks(); db.run.mockResolvedValue(run) })

it('averages position by impressions, for this site only', async () => {
  db.rows.mockResolvedValue([
    { siteUrl: 'sc-domain:me.com', query: 'a', position: 2, impressions: 90 },
    { siteUrl: 'https://www.me.com/', query: 'a', position: 12, impressions: 10 },
    { siteUrl: 'sc-domain:other.com', query: 'a', position: 50, impressions: 1000 },
  ])
  expect((await get()).body).toEqual({ ranks: { a: 3 } })
  expect(db.run.mock.calls[0][0].where).toEqual({ id: 'r', userId: 'u' })
  expect(db.rows.mock.calls[0][0].where.userId).toBe('u')
})

it('has nothing to say about other scans, and 404s on someone else’s', async () => {
  db.run.mockResolvedValue({ ...run, promptSource: 'keywords' })
  expect((await get()).body).toEqual({ ranks: {} })
  expect(db.rows).not.toHaveBeenCalled()
  db.run.mockResolvedValue(null)
  expect((await get()).status).toBe(404)
})
