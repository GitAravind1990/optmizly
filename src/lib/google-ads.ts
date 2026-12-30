import { hasAdConsent, hasRemarketingConsent } from '@/lib/analytics-consent'
import { trackMetaConversion } from '@/lib/meta-pixel'

/**
 * Google Ads conversion tracking: which ad click led to a free check, an account or a paid plan.
 *
 * Same rule as PostHog and Clarity: nothing is requested from Google until the visitor accepts.
 * Every call here is safe before that, or with the env vars unset, and does nothing.
 */
export type AdConversion = 'signup' | 'free_tool' | 'subscription'

/** Checked rather than trusted, so a mistyped env var means "off" instead of a tag that loads
 *  and reports to nobody. The id is `AW-` and digits; a label is the part after the slash. */
export function parseAdsId(raw: string | undefined): string | null {
  const id = raw?.trim() ?? ''
  return /^AW-\d{6,15}$/.test(id) ? id : null
}

/** A Tag Manager container id, `GTM-` and capitals or digits. */
export function parseGtmId(raw: string | undefined): string | null {
  const id = raw?.trim() ?? ''
  return /^GTM-[A-Z0-9]{4,12}$/.test(id) ? id : null
}

export function conversionTarget(rawId: string | undefined, rawLabel: string | undefined): string | null {
  const id = parseAdsId(rawId)
  const label = rawLabel?.trim() ?? ''
  return id && /^[\w-]{6,64}$/.test(label) ? `${id}/${label}` : null
}

// Written out in full: Next inlines NEXT_PUBLIC_* only where the whole name appears.
const ADS_ID = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID
const LABELS: Record<AdConversion, string | undefined> = {
  signup: process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL,
  free_tool: process.env.NEXT_PUBLIC_GOOGLE_ADS_FREE_TOOL_LABEL,
  subscription: process.env.NEXT_PUBLIC_GOOGLE_ADS_SUBSCRIPTION_LABEL,
}

/** What Tag Manager triggers listen for. Renaming one here silently stops the tag that uses it. */
const GTM_EVENTS: Record<AdConversion, string> = {
  signup: 'optmizly_signup',
  free_tool: 'optmizly_free_check',
  subscription: 'optmizly_subscription',
}

type AdsWindow = Window & { dataLayer?: unknown[] }

let started = false
let remarketing = false

// The tag reads real `arguments` objects from the queue and ignores plain arrays, so this
// cannot collect its parameters the usual way.
const gtag: (...args: unknown[]) => void = function () {
  const w = window as AdsWindow
  // eslint-disable-next-line prefer-rest-params
  ;(w.dataLayer = w.dataLayer || []).push(arguments)
}

/** Loads the Google tag, once, and only with consent. Returns whether it is running. */
export function startGoogleAds(): boolean {
  if (typeof window === 'undefined') return false
  if (started) syncRemarketing()
  if (!hasAdConsent()) return false
  if (started) return true
  const id = parseAdsId(ADS_ID)
  if (!id) return false
  // The tag sends the page URL and has no hook to edit it, so a page opened with an address to
  // audit (`?url=`, from the Chrome extension) does not load it. Clarity does the same.
  if (new URLSearchParams(window.location.search).has('url')) return false
  started = true

  // ad_personalization is what puts a visitor on our remarketing list. It needs its own yes:
  // someone who accepted the older banner is measured, not listed, until they answer again.
  remarketing = hasRemarketingConsent()
  gtag('consent', 'default', {
    ad_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: remarketing ? 'granted' : 'denied',
    analytics_storage: 'denied',
  })
  gtag('set', { allow_ad_personalization_signals: remarketing })
  // No gtag('config'): Google's snippet dropped it in 2026, and gtm.js configures itself from the
  // id it is loaded with. Adding one back alongside gtm.js is an install Google does not support.
  gtag('js', new Date())

  loadContainer(id)

  // Tag Manager shares the consent settings above, so a tag added there obeys the same answer.
  // The Ads conversions are NOT repeated in it: sent from both places, each would count twice.
  // Any tag added there that sends data to a new company is a /privacy change.
  const gtm = parseGtmId(GTM_ID)
  if (gtm) {
    pushEvent({ 'gtm.start': Date.now(), event: 'gtm.js' })
    loadContainer(gtm)
  }
  return true
}

/** Follows a changed answer while the tag is running, in both directions. */
function syncRemarketing(): void {
  const now = hasRemarketingConsent()
  if (now === remarketing) return
  remarketing = now
  gtag('consent', 'update', { ad_personalization: now ? 'granted' : 'denied' })
  gtag('set', { allow_ad_personalization_signals: now })
}

function loadContainer(id: string): void {
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtm.js?id=${id}`
  document.head.appendChild(script)
}

function pushEvent(event: Record<string, unknown>): void {
  const w = window as AdsWindow
  ;(w.dataLayer = w.dataLayer || []).push(event)
}

/** Reports a conversion to every ad platform that is set up and agreed to. No name, email or
 *  account id is sent, only that it happened and, for a paid plan, its price. True when at least
 *  one took it, so a caller that marks it as sent does not send it twice. */
export function trackAdConversion(kind: AdConversion, usd?: number): boolean {
  const google = trackGoogleConversion(kind, usd)
  const meta = trackMetaConversion(kind, usd)
  return google || meta
}

function trackGoogleConversion(kind: AdConversion, usd?: number): boolean {
  const target = conversionTarget(ADS_ID, LABELS[kind])
  if (!target || !startGoogleAds()) return false
  const price = usd ? { value: usd, currency: 'USD' } : {}
  gtag('event', 'conversion', { send_to: target, ...price })
  if (parseGtmId(GTM_ID)) pushEvent({ event: GTM_EVENTS[kind], ...price })
  return true
}
