import { beforeEach, expect, it, vi } from 'vitest'

const page = vi.fn()
const robots = vi.fn()
vi.mock('@/lib/homepage-seo-check', async orig => ({
  ...(await orig<object>()),
  fetchHomepage: () => page(),
  fetchGuarded: async (url: string) => {
    const body = url.endsWith('/robots.txt') ? robots() : null
    return body === null ? null : { finalUrl: url, body, contentType: 'text/plain', status: 200, truncated: false }
  },
}))

const refund = vi.fn(async () => {})
vi.mock('@/lib/public-rate-limit', () => ({
  consumeDailyIpQuota: async () => ({ allowed: true, remaining: 3, refund }),
}))
vi.mock('@/lib/posthog-server', () => ({ captureServerException: async () => {} }))
vi.mock('@/lib/auth', () => ({
  AuthError: class AuthError extends Error { constructor(public status: number, m: string) { super(m) } },
}))
vi.mock('@/lib/api', () => ({
  apiSuccess: (body: unknown) => Response.json(body),
  apiError: (e: Error & { status?: number }) => Response.json({ error: e.message }, { status: e.status ?? 500 }),
}))

import { auditReadiness } from '@/lib/ai-readiness'
import { isBotCheck } from '@/lib/bot-check'
import { POST } from '@/app/api/public/ai-readiness/route'

const serve = (html: string, status = 200) =>
  page.mockResolvedValue({ html, status, finalUrl: 'https://shop.test/', truncated: false })
const words = (n: number) => Array(n).fill('word').join(' ')

const AMAZON = '<html><head><title>Amazon.com</title></head><body><form action="/errors_page/validateCaptcha">Continue shopping</form></body></html>'

beforeEach(() => { refund.mockClear(); robots.mockReturnValue('User-agent: *\nDisallow: /cart') })

it.each([
  ['Akamai', '<meta http-equiv="refresh" content="5; URL=\'/?bm-verify=AAQ\'"><title>&nbsp;</title>'],
  ['Amazon', AMAZON],
  ['Cloudflare', '<title>Just a moment...</title><script>window._cf_chl_opt={}</script>'],
  ['Reddit', '<script>e.elements.namedItem("solution").value=n,e.requestSubmit()</script>'],
])('gives no score to a %s bot check served with a 200', async (_n, html) => {
  serve(html)
  const r = await auditReadiness('https://shop.test/')
  expect(r.score).toBeNull()
  expect(r.categories).toEqual([])
  expect(r.actions).toEqual([])
  expect(r.blocked).toEqual({ crawlers: { answer: [], training: [] } })
})

it('treats an empty 202 as a bot check', () => {
  expect(isBotCheck({ html: '', status: 202 }, 0)).toBe(true)
  expect(isBotCheck({ html: '', status: 200 }, 0)).toBe(false)
})

it('still scores a real page that merely loads bot protection', async () => {
  serve(`<title>Shop</title><script src="https://client.px-cloud.net/main.min.js"></script><div id="px-captcha"></div><p>${words(400)}</p>`)
  const r = await auditReadiness('https://shop.test/')
  expect(r.blocked).toBeUndefined()
  expect(r.score).not.toBeNull()
})

it('still scores a thin page with no challenge in it', async () => {
  serve('<title>App</title><div id="root"></div><script src="/a.js"></script>')
  const r = await auditReadiness('https://shop.test/')
  expect(r.blocked).toBeUndefined()
  expect(r.score).not.toBeNull()
})

it('reports robots.txt for a blocked page, and null when that was unreadable', async () => {
  serve(AMAZON)
  robots.mockReturnValue('User-agent: Claude-User\nUser-agent: GPTBot\nDisallow: /')
  let r = await auditReadiness('https://shop.test/')
  expect(r.blocked?.crawlers).toEqual({ answer: ['Claude-User (live answers)'], training: ['GPTBot (OpenAI)'] })
  expect(r.actions.map(a => a.title)).toEqual(['Blocked from live AI answers'])
  robots.mockReturnValue(null)
  r = await auditReadiness('https://shop.test/')
  expect(r.blocked).toEqual({ crawlers: null })
})

it.each(['Claude-User', 'Claude-SearchBot', 'Perplexity-User'])('counts a %s block against live answers', async agent => {
  serve(`<title>Shop</title><p>${words(400)}</p>`)
  robots.mockReturnValue(`User-agent: ${agent}\nDisallow: /`)
  const r = await auditReadiness('https://shop.test/')
  expect(r.categories.find(c => c.id === 'geo')?.detail).toContain(agent)
  expect(r.actions.map(a => a.title)).toContain('Blocked from live AI answers')
})

it('refunds a blocked audit and charges a scored one', async () => {
  const run = async () => (await POST(new Request('https://x.test', {
    method: 'POST', body: JSON.stringify({ url: 'shop.test' }),
  }) as never)).json()
  serve(AMAZON)
  expect((await run()).data.remaining).toBe(4)
  expect(refund).toHaveBeenCalledTimes(1)
  serve(`<title>Shop</title><p>${words(400)}</p>`)
  expect((await run()).data.remaining).toBe(3)
  expect(refund).toHaveBeenCalledTimes(1)
})
