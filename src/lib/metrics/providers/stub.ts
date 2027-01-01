import { availability, unavailable } from '../metric'
import type { MetricsProvider, MetricScope } from '../types'

/**
 * NOT IMPLEMENTED. A provider we may add later: every method answers null, `not_implemented`.
 * Replace the whole object with a real adapter; the registry and the tools need no change.
 */
function stubProvider(p: Pick<MetricsProvider, 'id' | 'source' | 'trafficScope'>): MetricsProvider {
  const none = (estimated: boolean, scope: MetricScope = null) =>
    unavailable({ source: p.source, scope, estimated }, 'not_implemented')
  const envelope = (domain: string) => ({ domain, fetchedAt: new Date().toISOString(), costUsd: 0 })
  const links = () => ({ backlinks: none(false), referringDomains: none(false), domainRating: none(true) })

  return {
    ...p,
    implemented: false,
    async getDomainMetrics(domain) {
      const metrics = { traffic: none(true, p.trafficScope), rankedKeywords: none(true, 'organic'), ...links() }
      return { ...envelope(domain), metrics, available: availability(metrics) }
    },
    async getBacklinks(domain) {
      const metrics = links()
      return {
        ...envelope(domain), metrics, topReferringDomains: null,
        profile: { nofollowLinks: none(false), referringIPs: none(false), brokenBacklinks: none(false), spamScore: none(true) }, topReason: 'not_implemented',
        available: { ...availability(metrics), topReferringDomains: false },
      }
    },
    async getBulkDomainMetrics(domains) {
      return new Map(domains.map(d => [d, { domainRating: none(true), referringDomains: none(false) }]))
    },
    async getTopPages(domain) {
      return { ...envelope(domain), rows: null, reason: 'not_implemented', available: false }
    },
    async getKeywordGaps(domain) {
      return { ...envelope(domain), rows: null, reason: 'not_implemented', available: false }
    },
    async getRankedKeywords(domain) {
      return {
        ...envelope(domain), total: none(true, 'organic'), keywords: null, reason: 'not_implemented',
        available: { total: false, keywords: false },
      }
    },
  }
}

export const seRanking = stubProvider({ id: 'se-ranking', source: 'SE Ranking', trafficScope: 'organic' })

/**
 * Its traffic is Similarweb's, read off public profiles, and covers every channel. So the scope
 * is `total`, never comparable with an organic estimate, and the label names where it came from.
 */
export const openWebNinja = stubProvider({
  id: 'openweb-ninja',
  source: 'OpenWeb Ninja (third-party data, scraped from Similarweb public profiles)',
  trafficScope: 'total',
})
