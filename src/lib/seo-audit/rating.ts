import { metricOrigin, metricText } from '../metrics/metric'
import type { Metric } from '../metrics/types'

/** Older audits hold `authorityScore` (0-100, earlier scale) or `oprScore` (0-10) instead. */
export type AuditBacklinkData = {
  domainRating?: Metric | null
  authorityScore?: number | null
  oprScore?: number | null
}

/** The domain score as an audit should print it, on the scale it was recorded in. Null when
 *  the audit never looked one up, such as pasted HTML. */
export function auditRating(d: AuditBacklinkData | undefined): { value: string; note: string } | null {
  if (d?.domainRating) {
    return { value: d.domainRating.value === null ? 'Not available' : `${metricText(d.domainRating)}/100`, note: metricOrigin(d.domainRating) }
  }
  if (d?.authorityScore != null) return { value: `${d.authorityScore}/100`, note: 'earlier scale, not comparable with newer audits' }
  if (d?.oprScore != null) return { value: `${d.oprScore.toFixed(1)}/10`, note: 'earlier scale, not comparable with newer audits' }
  return null
}
