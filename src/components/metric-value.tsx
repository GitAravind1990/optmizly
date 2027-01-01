import { metricOrigin, metricText } from '@/lib/metrics/metric'
import type { Metric } from '@/lib/metrics/types'

/** A metric's number, or "Not available". Hover says whose number it is, or why there is none. */
export function MetricValue({ metric: m, prefix = '', suffix = '' }: { metric: Metric; prefix?: string; suffix?: string }) {
  return (
    <span title={metricOrigin(m)} className={m.value === null ? 'font-medium text-slate-500' : undefined}>
      {m.value === null ? 'Not available' : `${prefix}${metricText(m)}${suffix}`}
    </span>
  )
}
