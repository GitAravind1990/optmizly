// The free, no-signup AI visibility checker at /tools/ai-visibility-checker.
//
// A one-off snapshot of the Agency AI Visibility tool: the same engine (runPrompt, both Google
// AI surfaces through DataForSEO), for up to three prompts, with nothing stored. What the paid
// tool adds is everything over time: prompts from Search Console, weekly runs, history,
// competitors and exports.
//
// Every limit a visitor can read lives here, so the page, the route, the free-tools list and
// llms.txt quote the same numbers rather than four typed copies of them.

/** Printed on the tool page, written into its markup, and given to the sitemap as lastmod.
 *  Move AIV_TOOL_UPDATED whenever the page's copy or the checker's behaviour changes. */
export const AIV_TOOL_PUBLISHED = '2026-12-21'
export const AIV_TOOL_UPDATED = '2026-12-30'

/** Prompts in one check. Each is one request, so the page can run them side by side. */
export const FREE_AIV_PROMPTS_PER_CHECK = 3

/** Full checks per IP per day. The route meters prompts, so this times the above. */
export const FREE_AIV_CHECKS_PER_DAY = 2

export const FREE_AIV_PROMPTS_PER_DAY = FREE_AIV_PROMPTS_PER_CHECK * FREE_AIV_CHECKS_PER_DAY

/** Shown wherever the limit is stated, so "2 checks a day" is one string, not several. */
export const FREE_AIV_LIMIT_LABEL = `${FREE_AIV_CHECKS_PER_DAY} checks a day`

export const MAX_BRAND_CHARS = 60
export const MAX_PROMPT_CHARS = 200

/**
 * The host a visitor means, from whatever they typed: "https://www.Example.com/page" and
 * "example.com" both become "example.com". Null when it is not a plausible public hostname.
 *
 * Only ever compared against the domains an AI answer cited; nothing is fetched from it, so
 * this is a matching key, not an SSRF boundary.
 */
export function normalizeDomain(input: string): string | null {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
  if (host.length < 4 || host.length > 253) return null
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null
  return host
}

/**
 * Starting prompts for a visitor who has none in mind. Brand-led on purpose: with only a
 * name to go on, the honest thing to test is whether the answers know the brand at all.
 * The page says to replace them with the questions customers ask, which test far more.
 */
export function examplePrompts(brand: string): string[] {
  const b = brand.trim() || 'your brand'
  return [`What is ${b}?`, `Is ${b} any good?`, `${b} alternatives`]
}
