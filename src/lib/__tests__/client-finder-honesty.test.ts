import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const refund = vi.fn(async () => {})
// The generated client is not needed here, and is absent on a checkout that has not run it.
vi.mock('@prisma/client', () => ({
  Plan: { FREE: 'FREE', STARTER: 'STARTER', PRO: 'PRO', AGENCY: 'AGENCY', AGENCY_PLUS: 'AGENCY_PLUS' },
}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/email', () => ({}))
vi.mock('@/lib/public-rate-limit', () => ({
  consumeMonthlyIpQuota: async () => ({ allowed: true, remaining: 2, refund }),
}))
vi.mock('@/lib/vendor-budget', async orig => ({
  ...(await orig<object>()),
  reserveVendorRequests: async () => ({}),
}))
vi.mock('@/lib/homepage-seo-check', async orig => ({
  ...(await orig<object>()),
  fetchHomepage: vi.fn(async (url: string) => ({ html: '<p>hi</p>', finalUrl: url, status: 200, truncated: false })),
}))

import { POST } from '@/app/api/public/prospect-finder/route'
import { analyzeHomepage } from '@/lib/homepage-seo-check'
import { probePlaces } from '@/lib/places-discovery'

const search = () =>
  POST(new Request('https://x.test', {
    method: 'POST',
    body: JSON.stringify({ industry: 'dentists', location: 'Austin' }),
  }) as never)
const google = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))
const denied = { error: { status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } }

beforeEach(() => {
  process.env.GOOGLE_PLACES_API_KEY = 'k'
  refund.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllGlobals())

it('says unavailable, and refunds, when Google refuses', async () => {
  google(403, denied)
  const res = await search()
  expect(res.status).toBe(503)
  expect((await res.json()).error).toMatch(/temporarily unavailable/)
  expect(refund).toHaveBeenCalledTimes(1)
})

it('still says nothing found when Google answers with nothing', async () => {
  google(200, {})
  const res = await search()
  expect(res.status).toBe(200)
  expect((await res.json()).message).toMatch(/No businesses found/)
})

it('checks twelve businesses', async () => {
  google(200, {
    places: Array.from({ length: 20 }, (_, i) => ({
      id: `p${i}`, displayName: { text: `Dentist ${i}` }, websiteUri: `https://d${i}.test/`,
    })),
  })
  expect((await (await search()).json()).scanned).toBe(12)
})

it('the health probe names the refusal', async () => {
  google(403, denied)
  await expect(probePlaces()).rejects.toThrow(/403 PERMISSION_DENIED/)
  google(200, { places: [{ id: 'a' }] })
  await expect(probePlaces()).resolves.toBe('search answered')
})

it('counts only headings that are on the page', () => {
  const html = `<h1 class="a">Real</h1><!-- <h1>Old</h1> --><script>x='<h1>Pop</h1>'</script><template><h1>T</h1></template>`
  expect(analyzeHomepage(html, 'https://a.test/').signals.h1Count).toBe(1)
  expect(analyzeHomepage('<h1>A</h1><h1>B</h1>', 'https://a.test/').signals.h1Count).toBe(2)
})
