import { callDataForSEO, organicMarket, isDataForSEOConfigured, type DfsAnswer } from '@/lib/dataforseo'
import { createCache, type Answer } from '../cache'
import { availability, metric, normalizeDomain, unavailable } from '../metric'
import type {
  BacklinkField, DomainMetricField, LinkProfileField, Metric, MetricList, MetricsProvider, MetricScope, UnavailableReason,
} from '../types'

/**
 * DataForSEO. Endpoints and fields checked against its docs and free sandbox on 2027-01-01.
 *
 *   traffic, keyword count   /dataforseo_labs/google/domain_rank_overview/live    $0.0121
 *   keyword list             /dataforseo_labs/google/ranked_keywords/live         $0.012 + $0.00012 a row
 *   links, domains, rating   /backlinks/summary/live                              $0.0240
 *   rating, many domains     /backlinks/bulk_ranks/live                           $0.0243 for up to 1000
 *   ref. domains, many       /backlinks/bulk_referring_domains/live               $0.0243 for up to 1000
 *   top referring domains    /backlinks/referring_domains/live                    $0.024 + $0.000036 a row
 *   top pages                /dataforseo_labs/google/relevant_pages/live          $0.012 + $0.00012 a row
 *   keyword gaps             /dataforseo_labs/google/domain_intersection/live     $0.012 + $0.00012 a row
 *   date of the Labs data    /dataforseo_labs/status                              free
 */

const SOURCE = 'DataForSEO'

type Call = <T>(path: string, body?: object, timeoutMs?: number) => Promise<DfsAnswer<T>>

type Overview = {
  items?: Array<{ metrics?: { organic?: { etv?: number | null; count?: number | null } | null } }> | null
}
type Keywords = {
  total_count?: number | null
  items?: Array<{
    keyword_data?: { keyword?: string; keyword_info?: { search_volume?: number | null } }
    ranked_serp_element?: { serp_item?: { rank_absolute?: number | null; etv?: number | null } }
  }> | null
}
type Summary = {
  rank?: number | null
  backlinks?: number | null
  referring_domains?: number | null
  referring_ips?: number | null
  broken_backlinks?: number | null
  backlinks_spam_score?: number | null
  referring_links_attributes?: { nofollow?: number | null } | null
}
type Bulk = { items?: Array<{ target?: string; rank?: number | null; referring_domains?: number | null }> | null }
type Referrers = { items?: Array<{ domain?: string; backlinks?: number | null; rank?: number | null }> | null }
type Pages = { items?: Array<{ page_address?: string; metrics?: { organic?: { etv?: number | null } | null } }> | null }
type Intersection = {
  items?: Array<{
    keyword_data?: {
      keyword?: string
      keyword_info?: { search_volume?: number | null }
      keyword_properties?: { keyword_difficulty?: number | null }
    }
    second_domain_serp_element?: unknown
  }> | null
}
type Status = { google?: { date_update?: string } }

/** What we keep: small, and already free of the provider's field names. */
type Traffic = { traffic: number | null; count: number | null; asOf: string | null }
type Links = {
  backlinks: number | null; referringDomains: number | null; rating: number | null; asOf: string
  profile: Record<LinkProfileField, number | null>
}
type BulkValues = { values: Record<string, number>; asOf: string }
type KeywordList = {
  total: number | null
  rows: Array<{ keyword: string; position: number | null; volume: number | null; traffic: number | null }>
  asOf: string | null
}
type PageList = { rows: Array<{ url: string; traffic: number | null }>; asOf: string | null }
type GapList = { rows: Array<{ keyword: string; volume: number | null; difficulty: number | null }>; asOf: string | null }
type TopDomains = { rows: Array<{ domain: string; backlinks: number | null; rating: number | null }>; asOf: string }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const meta = (estimated: boolean, scope: MetricScope = null) => ({ source: SOURCE, scope, estimated })

const META: Record<DomainMetricField, ReturnType<typeof meta>> = {
  traffic: meta(true, 'organic'),
  rankedKeywords: meta(true, 'organic'),
  backlinks: meta(false),
  referringDomains: meta(false),
  // A score DataForSEO works out from its link graph, not something it counted.
  domainRating: meta(true),
}
const PROFILE_META: Record<LinkProfileField, ReturnType<typeof meta>> = {
  nofollowLinks: meta(false), referringIPs: meta(false), brokenBacklinks: meta(false), spamScore: meta(true),
}

export function createDataForSEO(
  call: Call = callDataForSEO,
  cached = createCache(),
  configured: () => boolean = isDataForSEOConfigured,
): MetricsProvider {
  const now = () => new Date().toISOString()
  const refuse = (reason: UnavailableReason): Answer<never> => ({ ok: false, reason, fetchedAt: now(), costUsd: 0 })

  /** One paid call, parsed. `parse` returns null when the provider has nothing on the domain. */
  async function ask<R, T>(key: string, path: string, body: object, parse: (raw: R) => T | null | Promise<T | null>): Promise<Answer<T>> {
    if (!configured()) return refuse('not_configured')
    return cached<T>(`${key}:${JSON.stringify(body)}`, async () => {
      const res = await call<R>(path, body)
      if (!res.ok) return { ...refuse(res.reason), costUsd: res.costUsd }
      const data = res.result === null ? null : await parse(res.result)
      const common = { fetchedAt: now(), costUsd: res.costUsd }
      return data === null ? { ok: false, reason: 'no_data', ...common } : { ok: true, data, ...common }
    })
  }

  /** Labs data is a weekly snapshot, so its date is the snapshot's and not today's. */
  let labsDate: { value: string; until: number } | null = null
  async function labsAsOf(): Promise<string | null> {
    if (labsDate && labsDate.until > Date.now()) return labsDate.value
    // Short: it runs after the paid call, and a missing date must not cost the caller the answer.
    const res = await call<Status>('/v3/dataforseo_labs/status', undefined, 5_000)
    const value = res.ok ? res.result?.google?.date_update : undefined
    if (!value) return null
    labsDate = { value, until: Date.now() + 6 * 3_600_000 }
    return value
  }

  const traffic = (target: string, market: object) =>
    ask<Overview, Traffic>('dfs:overview', '/v3/dataforseo_labs/google/domain_rank_overview/live', { target, ...market }, async raw => {
      const organic = raw.items?.[0]?.metrics?.organic
      // No item, or a zero count, means it is in none of the results they track. Their traffic
      // for it is then 0 by arithmetic, which would read as a measurement of a live site.
      if (!organic || !num(organic.count)) return null
      return { traffic: num(organic.etv), count: num(organic.count), asOf: await labsAsOf() }
    })

  const links = (target: string) =>
    ask<Summary, Links>('dfs:links', '/v3/backlinks/summary/live',
      // Their own 0-100 scale. Dividing the 0-1000 one by ten ourselves is not the same number.
      { target, rank_scale: 'one_hundred' }, raw => {
        const refs = num(raw.referring_domains)
        // A domain they have never seen and one nobody links to both come back as all zeros.
        if (!refs && !num(raw.backlinks) && !num(raw.rank)) return null
        return {
          backlinks: num(raw.backlinks), referringDomains: refs, rating: num(raw.rank), asOf: now().slice(0, 10),
          // There is no dofollow count in the answer. Total minus nofollow is our sum, not theirs.
          profile: {
            nofollowLinks: num(raw.referring_links_attributes?.nofollow), referringIPs: num(raw.referring_ips),
            brokenBacklinks: num(raw.broken_backlinks), spamScore: num(raw.backlinks_spam_score),
          },
        }
      })

  const fromLinks = (a: Answer<Links>): Record<BacklinkField, Metric> => ({
    backlinks: a.ok ? metric(META.backlinks, a.data.backlinks, a.data.asOf) : unavailable(META.backlinks, a.reason),
    referringDomains: a.ok ? metric(META.referringDomains, a.data.referringDomains, a.data.asOf) : unavailable(META.referringDomains, a.reason),
    domainRating: a.ok ? metric(META.domainRating, a.data.rating, a.data.asOf) : unavailable(META.domainRating, a.reason),
  })

  const profileFrom = (a: Answer<Links>) => Object.fromEntries(Object.entries(PROFILE_META).map(([f, m]) => [
    f, a.ok ? metric(m, a.data.profile[f as LinkProfileField], a.data.asOf) : unavailable(m, a.reason),
  ])) as Record<LinkProfileField, Metric>

  /** One number for each of many domains. Both endpoints answer 0 for a domain they have never
   *  seen, which cannot be told from a real 0, so a 0 is left out. */
  const bulk = (key: string, path: string, targets: string[], body: object, read: (i: NonNullable<Bulk['items']>[number]) => unknown) =>
    targets.length
      ? ask<Bulk, BulkValues>(key, path, { targets, ...body }, raw => ({
          values: Object.fromEntries((raw.items ?? []).flatMap(i => i.target && num(read(i)) ? [[i.target, num(read(i))!]] : [])),
          asOf: now().slice(0, 10),
        }))
      : Promise.resolve<Answer<BulkValues>>(refuse('invalid_domain'))

  /** The oldest answer used, so a half-cached result does not claim to be fresh. */
  const envelope = (domain: string, answers: Answer<unknown>[]) => ({
    domain,
    fetchedAt: answers.map(a => a.fetchedAt).sort()[0] ?? now(),
    costUsd: answers.reduce((sum, a) => sum + a.costUsd, 0),
  })

  const clamp = (n: number | undefined, fallback: number) => Math.min(Math.max(1, Math.floor(n ?? fallback)), 1000)

  const list = <T, Row>(domain: string, a: Answer<T>, rows: (data: T) => Row[]): MetricList<Row> => ({
    ...envelope(domain, [a]),
    rows: a.ok ? rows(a.data) : null,
    ...(a.ok ? {} : { reason: a.reason }),
    available: a.ok,
  })

  return {
    id: 'dataforseo',
    source: SOURCE,
    trafficScope: 'organic',
    implemented: true,

    async getDomainMetrics(input, opts = {}) {
      const domain = normalizeDomain(input)
      const wants = (...f: DomainMetricField[]) => !opts.fields || f.some(x => opts.fields!.includes(x))
      const market = organicMarket(opts.location, opts.language)
      const skip = (wanted: boolean): Answer<never> =>
        refuse(!wanted ? 'not_requested' : domain ? 'unsupported_market' : 'invalid_domain')
      const wantsTraffic = wants('traffic', 'rankedKeywords')
      const wantsLinks = wants('backlinks', 'referringDomains', 'domainRating')
      const [t, l]: [Answer<Traffic>, Answer<Links>] = await Promise.all([
        domain && market && wantsTraffic ? traffic(domain, market) : skip(wantsTraffic),
        domain && wantsLinks ? links(domain) : skip(wantsLinks),
      ])
      const metrics = {
        traffic: t.ok ? metric(META.traffic, t.data.traffic, t.data.asOf) : unavailable(META.traffic, t.reason),
        rankedKeywords: t.ok ? metric(META.rankedKeywords, t.data.count, t.data.asOf) : unavailable(META.rankedKeywords, t.reason),
        ...fromLinks(l),
      }
      return { ...envelope(domain ?? input, [t, l].filter(a => a.ok || a.reason !== 'not_requested')), metrics, available: availability(metrics) }
    },

    async getBacklinks(input, opts = {}) {
      const domain = normalizeDomain(input)
      const limit = Math.min(Math.max(0, Math.floor(opts.topReferringDomains ?? 0)), 1000)
      const [l, top] = domain
        ? await Promise.all([
            links(domain),
            limit > 0
              ? ask<Referrers, TopDomains>('dfs:referrers', '/v3/backlinks/referring_domains/live',
                  { target: domain, limit, order_by: ['backlinks,desc'], rank_scale: 'one_hundred' }, raw => {
                    const rows = (raw.items ?? []).filter(i => i.domain)
                      .map(i => ({ domain: i.domain!, backlinks: num(i.backlinks), rating: num(i.rank) }))
                    return rows.length ? { rows, asOf: now().slice(0, 10) } : null
                  })
              : null,
          ])
        : [refuse('invalid_domain') as Answer<Links>, null]
      const metrics = fromLinks(l)
      const rows = top?.ok
        ? top.data.rows.map(r => ({
            domain: r.domain,
            backlinks: metric(META.backlinks, r.backlinks, top.data.asOf),
            // 0 here is "never rated", the same as in the summary, with nothing to tell them apart.
            domainRating: metric(META.domainRating, r.rating || null, top.data.asOf),
          }))
        : null
      return {
        ...envelope(domain ?? input, top ? [l, top] : [l]),
        metrics,
        profile: profileFrom(l),
        topReferringDomains: rows,
        ...(top && !top.ok ? { topReason: top.reason } : {}),
        available: { ...availability(metrics), topReferringDomains: rows !== null },
      }
    },

    async getBulkDomainMetrics(inputs, fields = ['domainRating', 'referringDomains']) {
      const domains = new Map(inputs.map(i => [i, normalizeDomain(i)]))
      // Sorted, so the same set in another order is the same cached answer.
      const targets = [...new Set([...domains.values()].filter(d => d !== null))].sort().slice(0, 1000)
      const skipped = Promise.resolve<Answer<BulkValues>>(refuse('not_requested'))
      const [rating, refs] = await Promise.all([
        fields.includes('domainRating')
          ? bulk('dfs:bulk-rank', '/v3/backlinks/bulk_ranks/live', targets, { rank_scale: 'one_hundred' }, i => i.rank) : skipped,
        fields.includes('referringDomains')
          ? bulk('dfs:bulk-refs', '/v3/backlinks/bulk_referring_domains/live', targets, {}, i => i.referring_domains) : skipped,
      ])
      const pick = (a: Answer<BulkValues>, f: 'domainRating' | 'referringDomains', d: string | null) =>
        !d ? unavailable(META[f], 'invalid_domain')
          : a.ok ? metric(META[f], a.data.values[d] ?? null, a.data.asOf) : unavailable(META[f], a.reason)
      return new Map([...domains].map(([input, d]) =>
        [input, { domainRating: pick(rating, 'domainRating', d), referringDomains: pick(refs, 'referringDomains', d) }]))
    },

    async getTopPages(input, opts = {}) {
      const domain = normalizeDomain(input)
      const market = organicMarket(opts.location, opts.language)
      const a: Answer<PageList> = domain && market
        ? await ask<Pages, PageList>('dfs:pages', '/v3/dataforseo_labs/google/relevant_pages/live', {
            target: domain, ...market, limit: clamp(opts.limit, 5), order_by: ['metrics.organic.etv,desc'],
          }, async raw => {
            const rows = (raw.items ?? []).filter(i => i.page_address)
              .map(i => ({ url: i.page_address!, traffic: num(i.metrics?.organic?.etv) }))
            return rows.length ? { rows, asOf: await labsAsOf() } : null
          })
        : refuse(domain ? 'unsupported_market' : 'invalid_domain')
      return list(domain ?? input, a, d => d.rows.map(r => ({
        url: r.url, traffic: metric(META.traffic, r.traffic, d.asOf),
      })))
    },

    async getKeywordGaps(input, competitorInput, opts = {}) {
      const domain = normalizeDomain(input)
      const competitor = normalizeDomain(competitorInput)
      const market = organicMarket(opts.location, opts.language)
      const a: Answer<GapList> = domain && competitor && market
        ? await ask<Intersection, GapList>('dfs:gaps', '/v3/dataforseo_labs/google/domain_intersection/live', {
            // Keywords target1 ranks for and target2 does not. This endpoint refuses order_by.
            target1: competitor, target2: domain, ...market, intersections: false, limit: clamp(opts.limit, 10),
          }, async raw => {
            const rows = (raw.items ?? []).filter(i => i.keyword_data?.keyword && !i.second_domain_serp_element).map(i => ({
              keyword: i.keyword_data!.keyword!,
              volume: num(i.keyword_data!.keyword_info?.search_volume),
              difficulty: num(i.keyword_data!.keyword_properties?.keyword_difficulty),
            }))
            return rows.length ? { rows, asOf: await labsAsOf() } : null
          })
        : refuse(domain && competitor ? 'unsupported_market' : 'invalid_domain')
      return list(domain ?? input, a, d => d.rows.map(r => ({
        keyword: r.keyword,
        searchVolume: metric(meta(true), r.volume, d.asOf),
        difficulty: metric(meta(true), r.difficulty, d.asOf),
      })))
    },

    async getRankedKeywords(input, opts = {}) {
      const domain = normalizeDomain(input)
      const market = organicMarket(opts.location, opts.language)
      const limit = clamp(opts.limit, 20)
      const a: Answer<KeywordList> = domain && market
        ? await ask<Keywords, KeywordList>('dfs:keywords', '/v3/dataforseo_labs/google/ranked_keywords/live', {
            target: domain, ...market, limit,
            order_by: ['keyword_data.keyword_info.search_volume,desc'],
            ...(opts.maxPosition
              ? { filters: [['ranked_serp_element.serp_item.rank_absolute', '<=', opts.maxPosition]] }
              : {}),
          }, async raw => {
            const rows = (raw.items ?? []).filter(i => i.keyword_data?.keyword).map(i => ({
              keyword: i.keyword_data!.keyword!,
              position: num(i.ranked_serp_element?.serp_item?.rank_absolute),
              volume: num(i.keyword_data!.keyword_info?.search_volume),
              traffic: num(i.ranked_serp_element?.serp_item?.etv),
            }))
            return rows.length ? { total: num(raw.total_count), rows, asOf: await labsAsOf() } : null
          })
        : refuse(domain ? 'unsupported_market' : 'invalid_domain')
      const total = a.ok ? metric(META.rankedKeywords, a.data.total, a.data.asOf) : unavailable(META.rankedKeywords, a.reason)
      const keywords = a.ok
        ? a.data.rows.map(r => ({
            keyword: r.keyword,
            // Seen on a results page, unlike the two beside it.
            position: metric(meta(false, 'organic'), r.position, a.data.asOf),
            searchVolume: metric(meta(true), r.volume, a.data.asOf),
            traffic: metric(META.traffic, r.traffic, a.data.asOf),
          }))
        : null
      return {
        ...envelope(domain ?? input, [a]), total, keywords,
        ...(a.ok ? {} : { reason: a.reason }),
        available: { total: total.value !== null, keywords: keywords !== null },
      }
    },
  }
}
