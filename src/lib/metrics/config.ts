import type { Capability, ProviderId } from './types'

/**
 * Which provider serves which metric. Switching one is an edit here and nowhere else.
 *
 * In code rather than an env var on purpose: a new provider receives the domains our users type
 * in, so it has to be disclosed in /privacy in the same commit (see CLAUDE.md).
 */
export const METRICS_CONFIG: Record<Capability, ProviderId> = {
  traffic: 'dataforseo',
  keywords: 'dataforseo',
  backlinks: 'dataforseo',
  domainRating: 'dataforseo',
}

const DEFAULT_CACHE_DAYS = 7

/** METRICS_CACHE_DAYS, or 7. 0 turns the cache off. */
export function cacheDays(raw = process.env.METRICS_CACHE_DAYS): number {
  const days = raw?.trim() ? Number(raw) : NaN
  return Number.isFinite(days) && days >= 0 && days <= 90 ? days : DEFAULT_CACHE_DAYS
}
