/**
 * Is this HTML the site's page, or the bot check standing in front of it?
 *
 * A challenge is often served with a 2xx, so status alone does not catch it. Measured
 * 2026-12-31: amazon.com scored 20/100 on the free audit from a 21-word interstitial, with
 * "No H1" and "No schema" reported as facts about a homepage nobody had read.
 *
 * Both halves are required: a marker AND almost no text. walmart.com's real homepage loads
 * PerimeterX and reCAPTCHA, so a marker alone would refuse sites we read perfectly well; and
 * little text alone is an ordinary client-rendered page, which is a finding and not a block.
 * Markers name the challenge itself, never just the vendor, for the same reason.
 */
const CHALLENGE_MARKERS: RegExp[] = [
  /\bbm-verify\b|\/_sec\/verify\b|sec-if-cpt-container/i, // Akamai
  /\/validateCaptcha\b/i,                                 // Amazon's "Continue shopping" page
  /\bawsWafCookieDomainList\b|\bgokuProps\b/,             // AWS WAF
  /\b_cf_chl_opt\b/,                                      // Cloudflare
  /\bcaptcha-delivery\.com\b/i,                           // DataDome
  /\bpx-captcha\b/i,                                      // PerimeterX / HUMAN
  /<iframe\b[^>]*_Incapsula_Resource/i,                   // Imperva
  /namedItem\(["']solution["']\)[\s\S]{0,80}requestSubmit/, // Reddit
]

/** The same line the audit draws for "not enough text to be a page". */
const MAX_CHALLENGE_WORDS = 150

export function isBotCheck(page: { html: string; status: number }, wordCount: number): boolean {
  if (wordCount >= MAX_CHALLENGE_WORDS) return false
  // AWS WAF answers 202 with an empty body and puts the challenge in a header.
  if (page.status === 202 && wordCount === 0) return true
  return CHALLENGE_MARKERS.some(m => m.test(page.html))
}
