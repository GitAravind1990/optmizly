import { beforeEach, expect, it, vi } from 'vitest'

/** Redis as far as this needs it. Expiry is driven by hand: dropping the key is the window lapsing. */
const { db, memory } = vi.hoisted(() => {
  const db = { values: new Map<string, unknown>() }
  const memory = {
    get: async (k: string) => db.values.get(k) ?? null,
    incr: async (k: string) => { const n = Number(db.values.get(k) ?? 0) + 1; db.values.set(k, n); return n },
    expire: async () => 1,
    set: async (k: string, v: string, o: { nx?: true }) => {
      if (o.nx && db.values.has(k)) return null
      db.values.set(k, v); return 'OK'
    },
    del: async (...ks: string[]) => { ks.forEach(k => db.values.delete(k)) },
  }
  return { db, memory }
})
const runPrompt = vi.hoisted(() => vi.fn())
const quota = vi.hoisted(() => ({ taken: 0, refunded: 0 }))

vi.mock('@/lib/ai-visibility', () => ({ runPrompt }))
vi.mock('@/lib/posthog-server', () => ({ captureServerException: async () => {} }))
vi.mock('@/lib/public-rate-limit', () => ({
  consumeDailyIpQuota: async () => {
    quota.taken++
    return { allowed: true, remaining: 5, refund: async () => { quota.refunded++ } }
  },
}))
vi.mock('@/lib/vendor-budget', () => ({
  AI_VISIBILITY_PUBLIC_DAILY_PROMPTS: 300, VENDOR_DATAFORSEO_AI_PUBLIC: 'x',
  VendorBudgetExceededError: class extends Error {}, reserveVendorRequests: async () => {},
}))
vi.mock('@/lib/auth', () => ({
  AuthError: class AuthError extends Error { constructor(public status: number, m: string) { super(m) } },
}))
vi.mock('@/lib/api', () => ({
  apiSuccess: (b: unknown) => Response.json(b),
  apiError: (e: Error & { status?: number }) => Response.json({ error: e.message }, { status: e.status ?? 500 }),
}))
vi.mock('@/lib/vendor-outage', async orig => {
  const real = await orig<typeof import('@/lib/vendor-outage')>()
  return { ...real, outageMonitor: (v: string) => real.outageMonitor(v, memory) }
})

const windowLapses = () => db.values.delete('outage:dataforseo-live-serp:waiting')

import { POST } from '@/app/api/public/ai-visibility/route'
import { outageMonitor } from '@/lib/vendor-outage'

const surface = { answerPresent: true, mentions: 0, cited: false, citedDomains: [] }
const answers = () => runPrompt.mockResolvedValue({ prompt: 'q', aiOverview: surface, aiMode: null })
const silent = () => runPrompt.mockResolvedValue({ prompt: 'q', aiOverview: null, aiMode: null })
const check = async () => {
  const res = await POST(new Request('https://x.test', {
    method: 'POST', body: JSON.stringify({ brand: 'Acme', domain: 'acme.com', prompt: 'best crm' }),
  }) as never)
  return { status: res.status, body: await res.json() }
}

beforeEach(() => { db.values.clear(); runPrompt.mockReset(); quota.taken = quota.refunded = 0 })

it('reports an outage on the third failure in a row, and refunds every one', async () => {
  silent()
  expect((await check()).status).toBe(502)
  expect((await check()).status).toBe(502)
  expect((await check()).body).toEqual({ outage: true })
  expect(quota).toEqual({ taken: 3, refunded: 3 })
})

it('answers at once during an outage, without the vendor or the quota', async () => {
  silent()
  for (let i = 0; i < 3; i++) await check()
  runPrompt.mockClear()
  expect((await check()).body).toEqual({ outage: true })
  expect(runPrompt).not.toHaveBeenCalled()
  expect(quota.taken).toBe(3)
})

it('lets one request through when the window lapses, and stays down if it fails', async () => {
  silent()
  for (let i = 0; i < 3; i++) await check()
  runPrompt.mockClear()
  windowLapses()
  const results = await Promise.all([check(), check(), check()])
  expect(runPrompt).toHaveBeenCalledTimes(1)
  expect(results.every(r => r.body.outage)).toBe(true)
})

it('goes back to normal after one answer', async () => {
  silent()
  for (let i = 0; i < 3; i++) await check()
  windowLapses()
  answers()
  expect((await check()).body.outcome).toBeDefined()
  expect((await check()).body.outcome).toBeDefined()
})

it('does not add up failures with an answer between them', async () => {
  silent(); await check(); await check()
  answers(); await check()
  silent()
  expect((await check()).status).toBe(502)
})

it('hands a slow prompt back uncounted, with what is needed to collect it', async () => {
  runPrompt.mockResolvedValue({ prompt: 'q', aiOverview: null, aiMode: null, late: { aiMode: 't' } })
  expect((await check()).body.outcome.late).toEqual({ aiMode: 't' })
  expect(quota).toEqual({ taken: 1, refunded: 1 })
  await check()
  expect((await check()).body).toEqual({ outage: true })
  expect(quota).toEqual({ taken: 3, refunded: 3 })
})

it('ignores failures that are not the vendor going quiet', async () => {
  runPrompt.mockRejectedValue(new Error('bug of ours'))
  for (let i = 0; i < 4; i++) expect((await check()).status).toBe(500)
})

it('fails open when Redis is unreachable or missing', async () => {
  const dead = async () => { throw new Error('down') }
  for (const redis of [null, { get: dead, incr: dead, expire: dead, set: dead, del: dead }]) {
    const m = outageMonitor('v', redis)
    expect(await m.isDown()).toBe(false)
    expect(await m.failed()).toBe(false)
    await m.answered()
  }
})
