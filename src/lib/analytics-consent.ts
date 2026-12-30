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
/** Being shown our ads later has its own record too, for the same reason: the banner first said
 *  so on 2026-12-27, and agreeing to measurement before then is not agreeing to this. */
export const REMARKETING_CONSENT_KEY = 'cookie_consent_remarketing'
/** Meta was not named in the policy before this key existed, so an earlier yes does not cover it. */
export const META_CONSENT_KEY = 'cookie_consent_meta'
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

export function hasRemarketingConsent(): boolean {
  if (!hasAdConsent()) return false
  try {
    return window.localStorage.getItem(REMARKETING_CONSENT_KEY) === 'accepted'
  } catch {
    return false
  }
}

export function hasMetaConsent(): boolean {
  if (!hasRemarketingConsent()) return false
  try {
    return window.localStorage.getItem(META_CONSENT_KEY) === 'accepted'
  } catch {
    return false
  }
}

/** True when nobody has answered, or when they accepted a banner that asked for less than the
 *  current one. Someone who declined is not asked again: more uses do not reopen a no. */
export function needsConsentAnswer(): boolean {
  const answer = window.localStorage.getItem(CONSENT_KEY)
  if (!answer) return true
  return answer === 'accepted' && !window.localStorage.getItem(META_CONSENT_KEY)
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
