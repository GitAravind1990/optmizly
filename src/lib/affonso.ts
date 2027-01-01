/**
 * Affiliate attribution through Affonso.
 *
 * Their pixel (loaded in the root layout) turns an affiliate link into a referral id, kept in
 * `window.affonso_referral` and a cookie of the same name. Affonso credits the sale when that id
 * arrives on the Dodo payment as `metadata.affonso_referral`.
 *
 * Separate from `?ref=` in ./referral, which is our own record and has its own metadata key.
 */
export const AFFONSO_PROGRAM_ID = 'cmyd36o8l000wlgkeezonn8th'
export const AFFONSO_COOKIE_DAYS = 30
/** The key Affonso reads. `metadata_affonso_referral` is the query-string form for static Dodo
 *  payment links, which we do not use. */
export const AFFONSO_KEY = 'affonso_referral'

/** The id comes from the browser, so its shape is checked before it goes to Dodo. */
export function sanitizeAffonsoReferral(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const id = raw.trim()
  return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : null
}

/** The visitor's referral id, or null. The cookie covers a click before the pixel has loaded. */
export function readAffonsoReferral(): string | null {
  try {
    const fromPixel = sanitizeAffonsoReferral((window as { affonso_referral?: unknown }).affonso_referral)
    if (fromPixel) return fromPixel
    const cookie = document.cookie.split('; ').find(c => c.startsWith(`${AFFONSO_KEY}=`))
    return cookie ? sanitizeAffonsoReferral(decodeURIComponent(cookie.slice(AFFONSO_KEY.length + 1))) : null
  } catch {
    // Attribution must never stop someone paying.
    return null
  }
}
