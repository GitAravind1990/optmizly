import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildMetaPayload, parseMetaEvent, sendToMeta } from '../meta-capi'

const ID = '123456789012345'
const ALL = {
  cookie_consent: 'accepted', cookie_consent_ads: 'accepted',
  cookie_consent_remarketing: 'accepted', cookie_consent_meta: 'accepted',
}

async function inBrowser(storage: Record<string, string>, search = '', id: string = ID) {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', id)
  const scripts: { src?: string }[] = []
  const win = {
    location: { search, pathname: '/tools/find-clients' },
    localStorage: { getItem: (k: string) => storage[k] ?? null },
  } as unknown as { fbq?: { queue: unknown[][]; disablePushState: boolean } }
  const post = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', { createElement: () => ({}), head: { appendChild: (s: object) => scripts.push(s) } })
  vi.stubGlobal('fetch', post)
  return { meta: await import('../meta-pixel'), win, scripts, post }
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('Meta Pixel', () => {
  it('contacts Meta for nobody who has not accepted a policy that names it', async () => {
    const notAgreed: [Record<string, string>, string, string][] = [
      [{}, '', ID],
      [{ ...ALL, cookie_consent_meta: '' }, '', ID],
      [{ ...ALL, cookie_consent: 'declined' }, '', ID],
      [ALL, '?url=https%3A%2F%2Fsecret.example', ID],
      [ALL, '', 'not-an-id'],
    ]
    for (const args of notAgreed) {
      const { meta, scripts, win, post } = await inBrowser(...args)
      expect(meta.trackMetaConversion('signup')).toBe(false)
      expect(scripts).toHaveLength(0)
      expect(win.fbq).toBeUndefined()
      expect(post).not.toHaveBeenCalled()
    }
  })

  it('sends one event from both sides under the same id, with nothing that names the buyer', async () => {
    const { meta, scripts, win, post } = await inBrowser(ALL)
    meta.startMetaPixel()
    expect(meta.trackMetaConversion('subscription', 19)).toBe(true)
    expect(scripts).toHaveLength(1)
    expect(win.fbq!.disablePushState).toBe(true)
    expect(win.fbq!.queue.slice(0, 3)).toEqual([['set', 'autoConfig', false, ID], ['init', ID], ['track', 'PageView']])
    const [, name, params, opts] = win.fbq!.queue[3] as [string, string, object, { eventID: string }]
    expect([name, params]).toEqual(['Purchase', { value: 19, currency: 'USD' }])
    const [url, init] = post.mock.calls[0] as unknown as [string, { body: string }]
    expect(url).toBe('/api/ad-event')
    expect(JSON.parse(init.body)).toEqual({ kind: 'subscription', eventId: opts.eventID, usd: 19, path: '/tools/find-clients' })
  })

  it('stops when consent is withdrawn, and resumes', async () => {
    const storage: Record<string, string> = { ...ALL }
    const { meta, win } = await inBrowser(storage)
    meta.startMetaPixel()
    storage.cookie_consent = 'declined'
    expect(meta.trackMetaConversion('free_tool')).toBe(false)
    expect(win.fbq!.queue.at(-1)).toEqual(['consent', 'revoke'])
    storage.cookie_consent = 'accepted'
    expect(meta.startMetaPixel()).toBe(true)
    expect(win.fbq!.queue.at(-1)).toEqual(['consent', 'grant'])
  })
})

describe('Conversions API', () => {
  const eventId = '5f0c7d0e-3b1a-4c55-9a55-1d2f3a4b5c6d'

  it('rebuilds what the browser sent and drops what does not fit', () => {
    expect(parseMetaEvent({ kind: 'signup', eventId, path: '/signup?email=a@b.c', usd: -5, extra: 1 }))
      .toEqual({ kind: 'signup', eventId, path: '/', usd: undefined })
    for (const bad of [null, {}, { kind: 'constructor', eventId }, { kind: 'signup', eventId: 'x' }]) {
      expect(parseMetaEvent(bad)).toBeNull()
    }
  })

  it('sends the visitor details Meta matches on, and only well-formed cookies', () => {
    const { data } = buildMetaPayload({ kind: 'free_tool', eventId, path: '/tools/find-clients' }, {
      ip: '203.0.113.7', userAgent: 'UA', fbp: 'fb.1.1558571054389.1098115397', fbc: '<script>',
    }, 1_800_000_000_500)
    expect(data[0]).toEqual({
      event_name: 'Lead', event_time: 1_800_000_000, event_id: eventId, action_source: 'website',
      event_source_url: 'https://optmizly.com/tools/find-clients',
      user_data: { client_ip_address: '203.0.113.7', client_user_agent: 'UA', fbp: 'fb.1.1558571054389.1098115397' },
    })
  })

  it('does nothing without a token, and never throws or logs it', async () => {
    const payload = buildMetaPayload({ kind: 'signup', eventId, path: '/' }, {})
    const call = vi.fn(async () => { throw new Error('down') })
    vi.stubGlobal('fetch', call)
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', ID)
    expect(await sendToMeta(payload)).toBe(false)
    expect(call).not.toHaveBeenCalled()
    vi.stubEnv('META_CAPI_TOKEN', 'secret-token')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await sendToMeta(payload)).toBe(false)
    const [url] = call.mock.calls[0] as unknown as [string]
    expect(url).toBe(`https://graph.facebook.com/v26.0/${ID}/events`)
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-token')
  })
})
