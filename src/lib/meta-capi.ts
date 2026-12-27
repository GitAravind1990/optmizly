import { META_EVENTS, parsePixelId } from '@/lib/meta-pixel'
import type { AdConversion } from '@/lib/google-ads'

export type MetaServerEvent = {
  kind: AdConversion
  eventId: string
  usd?: number
  path: string
}

/** Rebuilt field by field: this comes from a browser and goes out under our access token. */
export function parseMetaEvent(raw: unknown): MetaServerEvent | null {
  const b = (raw ?? {}) as Record<string, unknown>
  if (typeof b.kind !== 'string' || !Object.hasOwn(META_EVENTS, b.kind)) return null
  if (typeof b.eventId !== 'string' || !/^[\w-]{16,64}$/.test(b.eventId)) return null
  const usd = typeof b.usd === 'number' && b.usd > 0 && b.usd <= 2000 ? b.usd : undefined
  // Path only, never a query string, which is where an audited address would be.
  const path = typeof b.path === 'string' && /^\/[\w\-/]{0,200}$/.test(b.path) ? b.path : '/'
  return { kind: b.kind as AdConversion, eventId: b.eventId, usd, path }
}

/** Meta's browser ids: `fb.1.<time>.<value>`. Anything else in the cookie is dropped. */
export function metaCookie(value: string | undefined): string | undefined {
  return value && /^fb\.\d\.\d{10,16}\.[\w.-]{1,500}$/.test(value) ? value : undefined
}

export function buildMetaPayload(
  e: MetaServerEvent,
  who: { ip?: string; userAgent?: string; fbp?: string; fbc?: string },
  now = Date.now(),
) {
  const fbp = metaCookie(who.fbp)
  const fbc = metaCookie(who.fbc)
  return {
    data: [{
      event_name: META_EVENTS[e.kind],
      event_time: Math.floor(now / 1000),
      event_id: e.eventId,
      action_source: 'website',
      event_source_url: `https://optmizly.com${e.path}`,
      user_data: {
        ...(who.ip ? { client_ip_address: who.ip } : {}),
        ...(who.userAgent ? { client_user_agent: who.userAgent } : {}),
        ...(fbp ? { fbp } : {}),
        ...(fbc ? { fbc } : {}),
      },
      ...(e.usd ? { custom_data: { value: e.usd, currency: 'USD' } } : {}),
    }],
    // Set only while checking the setup: it shows events under Test Events in Events Manager.
    ...(process.env.META_TEST_EVENT_CODE ? { test_event_code: process.env.META_TEST_EVENT_CODE } : {}),
  }
}

/** Never throws, and logs Meta's reason without the token. */
export async function sendToMeta(payload: ReturnType<typeof buildMetaPayload>): Promise<boolean> {
  const id = parsePixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID)
  const token = process.env.META_CAPI_TOKEN?.trim()
  if (!id || !token) return false
  try {
    const res = await fetch(`https://graph.facebook.com/v26.0/${id}/events`, {
      method: 'POST',
      // In a header, not the address, so it cannot end up in a request log.
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) return true
    const err = await res.json().catch(() => null) as { error?: { code?: number; message?: string } } | null
    console.error(`[meta-capi] ${res.status} ${err?.error?.code ?? ''} ${err?.error?.message ?? ''}`)
  } catch (e) {
    console.error('[meta-capi]', e instanceof Error ? e.message : 'request failed')
  }
  return false
}
