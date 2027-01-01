/**
 * What every external SEO metric looks like inside this app.
 *
 * A number never travels alone: it carries who measured it, when, what it covers and whether it
 * is modelled. Nothing in this folder computes, estimates or fills in a metric. A value is what
 * a provider returned, or null with the reason there isn't one.
 */

/** Why a value is null. Only `no_data` is an answer; the rest mean we could not ask. */
export type UnavailableReason =
  | 'no_data'
  | 'not_implemented'
  | 'not_configured'
  | 'invalid_domain'
  | 'unsupported_market'
  | 'not_requested'
  /** An old report that held a stand-in number here instead of a measurement. */
  | 'not_measured'
  | 'daily_cap'
  | 'rate_limited'
  | 'timeout'
  | 'provider_error'

/** Traffic only: modelled organic search visits, or visits from every channel. */
export type MetricScope = 'organic' | 'total' | null

type Provenance = {
  scope: MetricScope
  /** Provider name as a reader should see it, e.g. "DataForSEO". */
  source: string
  /** True for modelled figures, false for things the provider counted. */
  estimated: boolean
}

export type Metric = Provenance & (
  | {
      value: number
      /** ISO date of the data. Null only if the provider would not say how old it is. */
      asOf: string | null
      reason?: undefined
    }
  | { value: null; asOf: null; reason: UnavailableReason }
)

/** Each of these is served by one provider; see config.ts. */
export type Capability = 'traffic' | 'keywords' | 'backlinks' | 'domainRating'

export type DomainMetricField =
  | 'traffic'
  | 'rankedKeywords'
  | 'backlinks'
  | 'referringDomains'
  | 'domainRating'

type Envelope = {
  domain: string
  /** When we asked the provider. Older than now when the answer came from the cache. */
  fetchedAt: string
  /** What this answer cost us in USD. 0 when cached. For the comparison script and budgets. */
  costUsd: number
}

export type DomainMetrics<F extends DomainMetricField = DomainMetricField> = Envelope & {
  metrics: Record<F, Metric>
  available: Record<F, boolean>
}

export type BacklinkField = 'backlinks' | 'referringDomains' | 'domainRating'

/** The rest of a domain's link profile, from the same answer. */
export type LinkProfileField = 'nofollowLinks' | 'referringIPs' | 'brokenBacklinks' | 'spamScore'

/** What can be looked up for a whole list of domains at the price of one. */
export type BulkField = 'domainRating' | 'referringDomains'
/** Keyed by the domains exactly as they were passed in. */
export type BulkMetrics = Map<string, Record<BulkField, Metric>>

export type ReferringDomainRow = { domain: string; backlinks: Metric; domainRating: Metric }

export type BacklinkMetrics = Envelope & {
  metrics: Record<BacklinkField, Metric>
  profile: Record<LinkProfileField, Metric>
  /** Null when not asked for, or when the lookup failed; `topReason` says which failure. */
  topReferringDomains: ReferringDomainRow[] | null
  topReason?: UnavailableReason
  available: Record<BacklinkField | 'topReferringDomains', boolean>
}

export type RankedKeywordRow = {
  keyword: string
  position: Metric
  searchVolume: Metric
  traffic: Metric
}

export type RankedKeywords = Envelope & {
  total: Metric
  /** Null when the lookup failed or the provider has no data; `reason` says which. */
  keywords: RankedKeywordRow[] | null
  reason?: UnavailableReason
  available: { total: boolean; keywords: boolean }
}

/** A list the provider sent, or null with the reason there isn't one. */
export type MetricList<Row> = Envelope & { rows: Row[] | null; reason?: UnavailableReason; available: boolean }

export type TopPageRow = { url: string; traffic: Metric }
export type KeywordGapRow = { keyword: string; searchVolume: Metric; difficulty: Metric }

/** `location` is a country code such as US or GB; `language` such as en. */
export type MarketOpts = { location?: string; language?: string }
/** `fields` limits the work, and the spend, to what the caller will use. */
export type DomainMetricsOpts<F extends DomainMetricField = DomainMetricField> = MarketOpts & { fields?: F[] }
/** `topReferringDomains` is how many to list. It is a second paid call, so 0 by default. */
export type BacklinksOpts = { topReferringDomains?: number }
export type ListOpts = MarketOpts & { limit?: number }
export type RankedKeywordsOpts = MarketOpts & { limit?: number; maxPosition?: number }

export interface MetricsProvider {
  id: ProviderId
  /** The name that reaches the label. Must say so if the data is somebody else's. */
  source: string
  /** What this provider's traffic number covers. Never mix the two in one comparison. */
  trafficScope: Exclude<MetricScope, null>
  implemented: boolean
  getDomainMetrics(domain: string, opts?: DomainMetricsOpts): Promise<DomainMetrics>
  getBacklinks(domain: string, opts?: BacklinksOpts): Promise<BacklinkMetrics>
  getRankedKeywords(domain: string, opts?: RankedKeywordsOpts): Promise<RankedKeywords>
  /** A field left out of `fields` is not looked up, and comes back as `not_requested`. */
  getBulkDomainMetrics(domains: string[], fields?: BulkField[]): Promise<BulkMetrics>
  /** Pages bringing the domain the most traffic. */
  getTopPages(domain: string, opts?: ListOpts): Promise<MetricList<TopPageRow>>
  /** Keywords `competitor` ranks for and `domain` does not. */
  getKeywordGaps(domain: string, competitor: string, opts?: ListOpts): Promise<MetricList<KeywordGapRow>>
}

export type ProviderId = 'dataforseo' | 'se-ranking' | 'openweb-ninja'
