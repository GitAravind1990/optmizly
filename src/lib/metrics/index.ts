// The only way tools get traffic, backlinks, ranked keywords or a domain rating. Which provider
// answers is decided in config.ts. SERVER ONLY.

import { METRICS_CONFIG } from './config'
import { availability } from './metric'
import { createDataForSEO } from './providers/dataforseo'
import { openWebNinja, seRanking } from './providers/stub'
import type {
  BacklinksOpts, BulkField, BulkMetrics, Capability, DomainMetricField, DomainMetrics, DomainMetricsOpts, ListOpts, MetricsProvider,
  ProviderId, RankedKeywordsOpts,
} from './types'

export * from './types'
export { metricLabel, metricText } from './metric'

export const PROVIDERS: Record<ProviderId, MetricsProvider> = {
  dataforseo: createDataForSEO(),
  'se-ranking': seRanking,
  'openweb-ninja': openWebNinja,
}

const CAPABILITY_OF: Record<DomainMetricField, Capability> = {
  traffic: 'traffic',
  rankedKeywords: 'keywords',
  backlinks: 'backlinks',
  referringDomains: 'backlinks',
  domainRating: 'domainRating',
}
const ALL_FIELDS = Object.keys(CAPABILITY_OF) as DomainMetricField[]

export function createMetrics(
  config: Record<Capability, ProviderId> = METRICS_CONFIG,
  providers: Record<ProviderId, MetricsProvider> = PROVIDERS,
) {
  return {
    /** Each field comes from the provider configured for it, and keeps that provider's label. */
    async getDomainMetrics<F extends DomainMetricField = DomainMetricField>(
      domain: string, opts: DomainMetricsOpts<F> = {},
    ): Promise<DomainMetrics<F>> {
      const providerFor = (f: DomainMetricField) => config[CAPABILITY_OF[f]]
      const wanted = opts.fields ?? (ALL_FIELDS as F[])
      const ids = [...new Set(wanted.map(providerFor))]
      const results = await Promise.all(ids.map(async id =>
        [id, await providers[id].getDomainMetrics(domain, { ...opts, fields: wanted.filter(f => providerFor(f) === id) })] as const))
      const byId = new Map(results)

      const metrics = {} as DomainMetrics<F>['metrics']
      for (const f of wanted) metrics[f] = byId.get(providerFor(f))!.metrics[f]
      const parts = results.map(([, r]) => r)
      return {
        domain: parts[0]?.domain ?? domain,
        fetchedAt: parts.map(r => r.fetchedAt).sort()[0] ?? new Date().toISOString(),
        costUsd: parts.reduce((sum, r) => sum + r.costUsd, 0),
        metrics,
        available: availability(metrics),
      }
    },
    getBacklinks: (domain: string, opts?: BacklinksOpts) =>
      providers[config.backlinks].getBacklinks(domain, opts),
    /** Many domains for the price of one. `fields` limits which of the two lookups are paid for. */
    async getBulkDomainMetrics(domains: string[], fields: BulkField[] = ['domainRating', 'referringDomains']): Promise<BulkMetrics> {
      const providerFor = (f: BulkField) => config[CAPABILITY_OF[f]]
      const answers = new Map(await Promise.all([...new Set((['domainRating', 'referringDomains'] as const).map(providerFor))].map(async id =>
        [id, await providers[id].getBulkDomainMetrics(domains, fields.filter(f => providerFor(f) === id))] as const)))
      const from = (f: BulkField, d: string) => answers.get(providerFor(f))!.get(d)![f]
      return new Map(domains.map(d => [d, { domainRating: from('domainRating', d), referringDomains: from('referringDomains', d) }]))
    },
    getTopPages: (domain: string, opts?: ListOpts) =>
      providers[config.traffic].getTopPages(domain, opts),
    getKeywordGaps: (domain: string, competitor: string, opts?: ListOpts) =>
      providers[config.keywords].getKeywordGaps(domain, competitor, opts),
    getRankedKeywords: (domain: string, opts?: RankedKeywordsOpts) =>
      providers[config.keywords].getRankedKeywords(domain, opts),
  }
}

export const metrics = createMetrics()
