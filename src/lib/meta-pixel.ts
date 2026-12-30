import { hasMetaConsent } from '@/lib/analytics-consent'
import type { AdConversion } from '@/lib/google-ads'

/**
 * Meta (Facebook and Instagram) ad measurement: the Pixel in the browser, and the same event
 * again from our server through /api/ad-event, which reaches Meta when the Pixel is blocked.
 * Both carry one event id, which is how Meta counts the pair once.
 *
 * Nothing is requested from Meta until the visitor accepts a banner whose policy names it.
 */
export function parsePixelId(raw: string | undefined): string | null {
  const id = raw?.trim() ?? ''
  return /^\d{10,20}$/.test(id) ? id : null
}

/** Meta's own standard names. An ad set can only optimise for one it recognises. */
export const META_EVENTS: Record<AdConversion, string> = {
  free_tool: 'Lead',
  signup: 'CompleteRegistration',
  subscription: 'Purchase',
}

const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue: unknown[]
  push: Fbq
  loaded: boolean
  version: string
  disablePushState: boolean
}
type MetaWindow = Window & { fbq?: Fbq; _fbq?: Fbq }

let started = false
let granted = false

function fbq(...args: unknown[]): void {
  ;(window as MetaWindow).fbq?.(...args)
}

/** Loads the Pixel, once, and only with consent. Returns whether it is running. */
export function startMetaPixel(): boolean {
  if (typeof window === 'undefined') return false
  // The Pixel sends the page address and cannot be told to edit it, so it does nothing while
  // that address carries one to audit (`?url=`). Google Ads and Clarity follow the same rule.
  const allowed = hasMetaConsent() && !new URLSearchParams(window.location.search).has('url')
  if (started) {
    if (allowed !== granted) fbq('consent', allowed ? 'grant' : 'revoke')
    granted = allowed
    return allowed
  }
  const id = parsePixelId(PIXEL_ID)
  if (!id || !allowed) return false
  started = granted = true

  const w = window as MetaWindow
  const queue = function (...args: unknown[]) {
    if (queue.callMethod) queue.callMethod(...args)
    else queue.queue.push(args)
  } as Fbq
  queue.queue = []
  queue.push = queue
  queue.loaded = true
  queue.version = '2.0'
  // One page view per visit is enough to build a visitor list. Left on, the Pixel would also
  // report the address of every dashboard page a customer opens.
  queue.disablePushState = true
  w.fbq = w._fbq = queue

  // Off: otherwise it reports button text and page details nobody chose to send.
  fbq('set', 'autoConfig', false, id)
  fbq('init', id)
  fbq('track', 'PageView')

  const script = document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/en_US/fbevents.js'
  document.head.appendChild(script)
  return true
}

/** Reports a conversion from the browser and from our server. No name, email or account id. */
export function trackMetaConversion(kind: AdConversion, usd?: number): boolean {
  if (!startMetaPixel()) return false
  const eventId = crypto.randomUUID()
  fbq('track', META_EVENTS[kind], usd ? { value: usd, currency: 'USD' } : {}, { eventID: eventId })
  fetch('/api/ad-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, eventId, usd, path: window.location.pathname }),
    keepalive: true,
  }).catch(() => { /* The Pixel has its own copy. */ })
  return true
}
