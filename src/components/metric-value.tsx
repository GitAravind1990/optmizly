import { metricOrigin, metricText } from '@/lib/metrics/metric'
import type { Metric } from '@/lib/metrics/types'

/** A metric's number, or "Not available". Hover says whose number it is, or why there is none. */
export function MetricValue({ metric: m, prefix = '', suffix = '', digits }: {
  metric: Metric; prefix?: string; suffix?: string
  /** Decimals to keep, for scores on a 0-10 scale. Whole numbers otherwise. */
  digits?: number
}) {
  return (
    <span title={metricOrigin(m)} className={m.value === null ? 'font-medium text-slate-500' : undefined}>
      {m.value === null ? 'Not available' : `${prefix}${digits ? m.value.toFixed(digits) : metricText(m)}${suffix}`}
    </span>
  )
}
