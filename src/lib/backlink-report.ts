import { metric, unavailable } from './metrics/metric'
import type { BacklinkField, LinkProfileField, Metric } from './metrics/types'

/** What one Domain Analysis measured. */
export type BacklinkSnapshot = {
  metrics: Record<BacklinkField, Metric>
  profile: Record<LinkProfileField, Metric>
}

/** Scores on the two earlier scales are not comparable with today's, and are never converted. */
export type RatingScale = 'current' | 'earlier-100' | 'earlier-10'

export type BacklinkReport = BacklinkSnapshot & {
  id: string
  domain: string
  createdAt: string
  ratingScale: RatingScale
}

export type BacklinkRow = {
  id: string
  domain: string
  createdAt: Date | string
  backlinksTotal: bigint | number
  nofollowLinks: bigint | number
  referringDomains: number
  referringIPs: number
  brokenBacklinks: number
  spamScore: number
  authorityScore: number | null
  oprScore: number
  topBacklinks: string
}

/** Kept in `topBacklinks`, a JSON column this tool never filled, so no migration is needed. */
export const encodeBacklinks = (s: BacklinkSnapshot): string => JSON.stringify({ v: 2, metrics: s.metrics, profile: s.profile })

/** The only reader of a stored analysis. Used by the list and the report. */
export function readBacklinks(row: BacklinkRow): BacklinkReport {
  const base = { id: row.id, domain: row.domain, createdAt: new Date(row.createdAt).toISOString() }
  try {
    const stored = JSON.parse(row.topBacklinks) as (BacklinkSnapshot & { v?: number }) | null
    if (stored?.v === 2) return { ...base, metrics: stored.metrics, profile: stored.profile, ratingScale: 'current' }
  } catch { /* an old row */ }

  const asOf = base.createdAt.slice(0, 10)
  const meta = (estimated: boolean, source = 'DataForSEO') => ({ source, scope: null, estimated })
  // A failed lookup was stored as 0, so an old 0 cannot be told from a missing value.
  const old = (m: ReturnType<typeof meta>, v: number): Metric => v ? metric(m, v, asOf) : unavailable(m, 'not_measured')
  const scale: RatingScale = row.authorityScore === null && row.oprScore > 0 ? 'earlier-10' : 'earlier-100'
  return {
    ...base,
    metrics: {
      backlinks: old(meta(false), Number(row.backlinksTotal)),
      referringDomains: old(meta(false), row.referringDomains),
      domainRating: scale === 'earlier-10'
        ? metric(meta(true, 'OpenPageRank'), row.oprScore, asOf)
        : row.authorityScore === null ? unavailable(meta(true), 'not_measured') : metric(meta(true), row.authorityScore, asOf),
    },
    profile: {
      nofollowLinks: old(meta(false), Number(row.nofollowLinks)),
      referringIPs: old(meta(false), row.referringIPs),
      brokenBacklinks: old(meta(false), row.brokenBacklinks),
      spamScore: old(meta(true), row.spamScore),
    },
    ratingScale: scale,
  }
}

/** Score bands on DataForSEO's 0-100 scale. They sit at 81 and 45 because that is where the
 *  old 60 and 30 fall on it, so a site keeps the band it had unless its links changed. */
export const ratingBand = (score: number): 'high' | 'medium' | 'low' => score >= 81 ? 'high' : score >= 45 ? 'medium' : 'low'

export function reportBand(r: BacklinkReport): 'high' | 'medium' | 'low' | null {
  const v = r.metrics.domainRating.value
  if (v === null) return null
  if (r.ratingScale === 'current') return ratingBand(v)
  const pct = r.ratingScale === 'earlier-10' ? v * 10 : v
  return pct >= 60 ? 'high' : pct >= 30 ? 'medium' : 'low'
}

export const scaleNote = (s: RatingScale): string =>
  s === 'current' ? '0–100' : s === 'earlier-10' ? '0–10, earlier scale' : '0–100, earlier scale'
