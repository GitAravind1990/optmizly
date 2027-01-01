import type { Metric, MetricScope, UnavailableReason } from './types'

type Meta = { scope: MetricScope; source: string; estimated: boolean }

export const unavailable = (meta: Meta, reason: UnavailableReason): Metric =>
  ({ ...meta, value: null, asOf: null, reason })

/** A provider's number, or `no_data` when it sent none. Never turns a missing field into 0. */
export function metric(meta: Meta, value: unknown, asOf: string | null): Metric {
  return typeof value === 'number' && Number.isFinite(value)
    ? { ...meta, value, asOf }
    : unavailable(meta, 'no_data')
}

/** { traffic: Metric, … } to { traffic: true, … } */
export function availability<K extends string>(metrics: Record<K, Metric>): Record<K, boolean> {
  const out = {} as Record<K, boolean>
  for (const k of Object.keys(metrics) as K[]) out[k] = metrics[k].value !== null
  return out
}

/** "HTTPS://www.Example.com/page" to "example.com". Null when it is not a domain. */
export function normalizeDomain(input: string): string | null {
  const host = input.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#:]/)[0]
    .replace(/^www\./, '').replace(/\.$/, '')
  return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,}|xn--[a-z0-9-]+)$/.test(host) ? host : null
}

const REASON_TEXT: Record<UnavailableReason, string> = {
  no_data: 'no data for this site',
  not_implemented: 'provider not connected',
  not_configured: 'provider not set up',
  invalid_domain: 'not a valid domain',
  unsupported_market: 'country not supported',
  not_requested: 'not looked up',
  not_measured: 'not measured in this report',
  daily_cap: 'daily data limit reached, try again tomorrow',
  rate_limited: 'too many lookups, try again shortly',
  timeout: 'the provider took too long',
  provider_error: 'the lookup failed',
}

/**
 * The caption that goes with a number: "Estimated organic traffic · DataForSEO · as of 2027-01".
 * `name` is the plain noun: "traffic", "referring domains".
 */
export const metricLabel = (name: string, m: Metric): string => m.value === null
  ? `${metricName(name, m)} · ${m.source} · not available (${REASON_TEXT[m.reason]})`
  : `${metricName(name, m)} · ${metricOrigin(m)}`

/** "Estimated organic traffic" */
export function metricName(name: string, m: Metric): string {
  const words = [m.estimated ? 'estimated' : '', m.scope ?? '', name].filter(Boolean).join(' ')
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** "DataForSEO · as of 2027-01", or why there is no number. Goes beside metricText(). */
export function metricOrigin(m: Metric): string {
  if (m.value === null) return `${m.source} · ${REASON_TEXT[m.reason]}`
  return m.asOf ? `${m.source} · as of ${m.asOf.slice(0, 7)}` : m.source
}

export const reasonText = (r: UnavailableReason): string => REASON_TEXT[r]

export const metricText = (m: Metric): string =>
  m.value === null ? 'not available' : Math.round(m.value).toLocaleString('en-US')
