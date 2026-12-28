/**
 * Is the website Google lists for a business actually that business's website?
 *
 * Asked because a wrong answer does not look wrong. On 2026-12-28 four of the "leads" from
 * five live searches were a Facebook page, a booking page, a business directory and a server's
 * "Index of /" listing, each scored as though the business had built it badly. An agency that
 * pitches from one of those loses the client on the first call.
 */

/** Sites that host a page about a business without being the business's own site. */
const THIRD_PARTY = [
  'facebook.com', 'fb.com', 'instagram.com', 'linkedin.com', 'tiktok.com', 'twitter.com', 'x.com',
  'youtube.com', 'pinterest.com', 'nextdoor.com', 'linktr.ee', 'wa.me', 'whatsapp.com',
  'google.com', 'goo.gl', 'g.page', 'g.co',
  'yelp.com', 'yellowpages.com', 'bbb.org', 'angi.com', 'thumbtack.com', 'homeadvisor.com', 'houzz.com',
  'tripadvisor.com', 'healthgrades.com', 'zocdoc.com', 'avvo.com', 'findlaw.com', 'realtor.com', 'zillow.com',
  'simplybook.me', 'booksy.com', 'vagaro.com', 'fresha.com', 'schedulicity.com', 'styleseat.com',
  'glossgenius.com', 'squareup.com', 'calendly.com', 'acuityscheduling.com', 'mindbodyonline.com',
  'opentable.com', 'doordash.com', 'ubereats.com', 'grubhub.com', 'toasttab.com',
]

export function isThirdPartySite(url: string | undefined | null): boolean {
  if (!url) return false
  try {
    const host = new URL(url).hostname.toLowerCase()
    return THIRD_PARTY.some(d => host === d || host.endsWith(`.${d}`))
  } catch {
    return false
  }
}

/** A server that answers with something nobody wrote: a file listing, a default page, a
 *  parked domain. There is no website here to improve. */
export function isPlaceholderPage(html: string): boolean {
  const title = (html.match(/<title[^>]*>([^<]{0,200})/i)?.[1] ?? '').trim()
  if (/^index of \//i.test(title)) return true
  // Only on small pages, so an article that mentions a domain for sale is not caught.
  return html.length < 40_000 &&
    /\b(this domain (name )?(is|may be) for sale|buy this domain|domain is parked|parked free|welcome to nginx|apache2? [\w ]*default page|test page for the apache)\b/i.test(html)
}

/**
 * Words that say what a business does rather than which business it is. Matching one of these
 * proves nothing: every plumber's page says "plumbing".
 */
const GENERIC = new Set((
  'the and for of inc llc ltd pllc plc llp corp company companies group services service solutions pro pros ' +
  'best top local city county north south east west central home homes house family shop store studio center centre ' +
  'plumber plumbers plumbing electric electrical electrician electricians roofing roofers roofer construction contractor ' +
  'contractors contracting builders remodeling renovation renovations heating cooling air conditioning hvac repair ' +
  'dental dentist dentists dentistry orthodontics clinic medical health healthcare doctor doctors care spa medspa salon ' +
  'beauty skin skincare aesthetics wellness law legal lawyer lawyers attorney attorneys firm office offices ' +
  'restaurant cafe coffee bar grill kitchen bakery auto car cars wash detailing cleaning landscaping lawn pool ' +
  'real estate realty agency marketing design school academy gym fitness veterinary animal hospital'
).split(' '))

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Whether a page plausibly belongs to the named business: it shows the phone number Google
 * has, or its text or domain carries a word that identifies them.
 *
 * Leans towards yes. A false "no" drops a real lead; the cases worth catching (a directory, a
 * lead-generation page for another city) mention neither.
 */
export function siteMatchesBusiness(
  biz: { name: string; address?: string; phone?: string },
  html: string,
  finalUrl: string,
): boolean {
  // A name in another script is often written differently on the site itself.
  if (/[^\u0000-\u024f\u2010-\u2027]/.test(biz.name)) return true

  // The last nine digits, so "(512) 555-0100" and "+1 512 555 0100" agree.
  const phone = (biz.phone ?? '').replace(/\D/g, '').slice(-9)
  if (phone.length >= 7 && html.replace(/\D/g, '').includes(phone)) return true

  const place = new Set(fold(biz.address ?? '').split(/[^a-z0-9]+/))
  const words = fold(biz.name).replace(/['’]/g, '').split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3 && !GENERIC.has(w) && !place.has(w))
  if (words.length === 0) return true

  let host = ''
  try { host = new URL(finalUrl).hostname.toLowerCase() } catch { /* leave empty */ }
  const text = fold(html).replace(/['’]|&#0?39;|&rsquo;/g, '')
  return words.some(w => host.includes(w) || new RegExp(`\\b${w}\\b`).test(text))
}
