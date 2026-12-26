/**
 * The visitor's answer to the cookie banner, read in one place.
 *
 * /privacy says PostHog and Clarity are never loaded unless the visitor accepts. Clarity
 * honoured that and PostHog did not: it started for everyone, before the banner was answered.
 * Anything optional asks here first.
 */
export const CONSENT_KEY = 'cookie_consent'
/** Ad measurement has its own record because the banner did not mention it before 2026-12-26.
 *  Someone who accepted analytics then has not agreed to this. */
export const ADS_CONSENT_KEY = 'cookie_consent_ads'
export const CONSENT_EVENT = 'cookie-consent-change'

export function hasAnalyticsConsent(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(CONSENT_KEY) === 'accepted'
  } catch {
    // Private mode, or storage blocked. Absence of consent is not consent.
    return false
  }
}

export function hasAdConsent(): boolean {
  if (!hasAnalyticsConsent()) return false
  try {
    return window.localStorage.getItem(ADS_CONSENT_KEY) === 'accepted'
  } catch {
    return false
  }
}

/** Calls back when the answer changes, here or in another tab. Returns the unsubscribe. */
export function onConsentChange(callback: () => void): () => void {
  window.addEventListener(CONSENT_EVENT, callback)
  // `storage` only fires in the other tabs.
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(CONSENT_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}
