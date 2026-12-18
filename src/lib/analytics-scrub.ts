/**
 * Keeps the address someone audits out of analytics.
 *
 * The Chrome extension opens the free audit as `?url=<the page being read>`, and every
 * analytics tool here records page URLs with their query string. /tools/ai-search-readiness
 * and /privacy both say the address goes to no third party, so the parameter is removed
 * before anything is sent. Only `url` is touched: `src`, `ref` and utm_* are ours to count.
 */
export function scrubAuditUrl(value: string): string {
  if (!/[?&]url=/i.test(value)) return value
  return value
    .replace(/([?&])url=[^&#\s"'<>]*/gi, '$1')
    .replace(/&{2,}/g, '&')
    .replace(/\?&+/g, '?')
    .replace(/[?&]+(?=$|[#\s"'<>])/g, '')
}

/** scrubAuditUrl over every string in an event. The URL turns up in $current_url, $referrer,
 *  $initial_*, $set_once and exception frames, so naming the keys would miss the next one. */
export function scrubDeep<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return scrubAuditUrl(value) as T
  if (value === null || typeof value !== 'object' || depth > 8) return value
  if (Array.isArray(value)) return value.map(v => scrubDeep(v, depth + 1)) as T
  // Dates and class instances pass through; rebuilding them as plain objects would break them.
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return value
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, scrubDeep(v, depth + 1)]),
  ) as T
}
