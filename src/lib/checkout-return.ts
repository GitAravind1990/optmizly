/**
 * Dodo sends a buyer back to our return_url with their email address, licence key and
 * payment ids added to the query string.
 *
 * Every analytics tool here records page URLs, so left alone that puts a customer's email in
 * PostHog, Clarity and Google Ads, and /privacy says Google never receives it. Nothing in the
 * app reads these parameters: the plan comes from the webhook, never from the browser.
 */
const RETURN_PATH = '/dashboard/settings'
const DODO_PARAMS = ['email', 'license_key', 'subscription_id', 'payment_id', 'status']

/** The same address without what Dodo added, or null when there is nothing to remove. */
export function cleanCheckoutReturn(href: string): string | null {
  const url = new URL(href)
  if (url.pathname !== RETURN_PATH) return null
  const present = DODO_PARAMS.filter(p => url.searchParams.has(p))
  if (present.length === 0) return null
  present.forEach(p => url.searchParams.delete(p))
  return url.toString()
}
