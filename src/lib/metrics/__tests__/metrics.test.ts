import { describe, expect, it, vi } from 'vitest'
import type { DfsAnswer } from '@/lib/dataforseo'
import { createMetrics, PROVIDERS } from '..'
import { createCache, memoryStore } from '../cache'
import { cacheDays, METRICS_CONFIG } from '../config'
import { metricLabel, metricText, normalizeDomain } from '../metric'
import { createDataForSEO } from '../providers/dataforseo'
import { openWebNinja, seRanking } from '../providers/stub'

const OVERVIEW = { items: [{ metrics: { organic: { etv: 2062.9, count: 1388 } } }] }
const SUMMARY = { rank: 61, backlinks: 113640, referring_domains: 4404 }
const KEYWORDS = {
  total_count: 1388,
  items: [{ keyword_data: { keyword: 'serp api', keyword_info: { search_volume: null } }, ranked_serp_element: { serp_item: { rank_absolute: 3, etv: 12.5 } } }],
}

/** Answers by path. A string is a failure reason, anything else the result. */
function provider(answers: Record<string, unknown> = {}, days = 7) {
  const all: Record<string, unknown> = {
    status: { google: { date_update: '2026-12-29' } },
    domain_rank_overview: OVERVIEW, summary: SUMMARY, ranked_keywords: KEYWORDS, ...answers,
  }
  const calls: Array<{ path: string; body?: object }> = []
  const call = async (path: string, body?: object) => {
    calls.push({ path, body })
    await new Promise(r => setTimeout(r, 1))
    const a = all[Object.keys(all).find(k => path.includes(k))!]
    return (typeof a === 'string'
      ? { ok: false, reason: a, detail: '', costUsd: 0 }
      : { ok: true, result: a, costUsd: body ? 0.01 : 0 }) as DfsAnswer<never>
  }
  const p = createDataForSEO(call, createCache(memoryStore(), () => days), () => true)
  return { p, calls, paid: () => calls.filter(c => c.body).length }
}

describe('DataForSEO adapter', () => {
  it('passes through the numbers with where they came from', async () => {
    const r = await provider().p.getDomainMetrics('https://www.Example.com/page')
    expect(r.domain).toBe('example.com')
    expect(r.metrics.traffic).toEqual({ value: 2062.9, scope: 'organic', source: 'DataForSEO', asOf: '2026-12-29', estimated: true })
    expect(r.metrics.rankedKeywords.value).toBe(1388)
    expect(r.metrics.referringDomains).toMatchObject({ value: 4404, scope: null, estimated: false })
    expect(r.metrics.domainRating).toMatchObject({ value: 61, estimated: true })
    expect(Object.values(r.available)).toEqual([true, true, true, true, true])
  })

  it('asks for the provider\'s own 0-100 rating instead of converting one', async () => {
    const { p, calls } = provider()
    await p.getBacklinks('example.com')
    expect(calls[0].body).toMatchObject({ rank_scale: 'one_hundred' })
  })

  it.each([
    ['nothing returned', null],
    ['no items', { items: null }],
    ['a zero count', { items: [{ metrics: { organic: { etv: 0, count: 0 } } }] }],
  ])('says no data rather than 0 traffic for %s', async (_, domain_rank_overview) => {
    const r = await provider({ domain_rank_overview }).p.getDomainMetrics('tiny.example')
    expect(r.metrics.traffic).toMatchObject({ value: null, asOf: null, reason: 'no_data' })
    expect(r.metrics.rankedKeywords.value).toBeNull()
    expect(r.metrics.backlinks.value).toBe(113640)
  })

  it('keeps a real zero: ranked keywords that bring no visits', async () => {
    const r = await provider({ domain_rank_overview: { items: [{ metrics: { organic: { etv: 0, count: 2 } } }] } }).p.getDomainMetrics('a.com')
    expect(r.metrics.traffic.value).toBe(0)
  })

  it('treats an all-zero link profile as unknown, and a linked site rated 0 as rated 0', async () => {
    const empty = await provider({ summary: { rank: 0, backlinks: 0, referring_domains: 0 } }).p.getBacklinks('a.com')
    expect(empty.metrics.domainRating).toMatchObject({ value: null, reason: 'no_data' })
    const small = await provider({ summary: { rank: 0, backlinks: 40, referring_domains: 23 } }).p.getBacklinks('a.com')
    expect(small.metrics.domainRating.value).toBe(0)
  })

  it.each(['daily_cap', 'rate_limited', 'timeout', 'provider_error'])('returns null with the reason on %s', async reason => {
    const { p } = provider({ domain_rank_overview: reason, summary: reason, ranked_keywords: reason })
    const d = await p.getDomainMetrics('a.com')
    for (const m of Object.values(d.metrics)) expect(m).toMatchObject({ value: null, reason })
    expect(await p.getRankedKeywords('a.com')).toMatchObject({ keywords: null, reason, total: { value: null } })
  })

  it('does not fill in a keyword field the provider left empty', async () => {
    const r = await provider().p.getRankedKeywords('a.com')
    expect(r.keywords![0].searchVolume).toMatchObject({ value: null, reason: 'no_data' })
    expect(r.keywords![0].position).toMatchObject({ value: 3, estimated: false })
  })

  it('lists top pages and keyword gaps, leaving out keywords both sites rank for', async () => {
    const kw = (keyword: string, extra = {}) => ({ keyword_data: { keyword, keyword_info: { search_volume: 90 }, keyword_properties: {} }, ...extra })
    const { p, calls } = provider({
      relevant_pages: { items: [{ page_address: 'https://a.com/x', metrics: { organic: { etv: 5 } } }] },
      domain_intersection: { items: [kw('only them'), kw('both', { second_domain_serp_element: {} })] },
    })
    expect((await p.getTopPages('a.com')).rows).toMatchObject([{ url: 'https://a.com/x', traffic: { value: 5 } }])
    const gaps = await p.getKeywordGaps('mine.com', 'them.com')
    expect(gaps.rows).toMatchObject([{ keyword: 'only them', searchVolume: { value: 90 }, difficulty: { value: null, reason: 'no_data' } }])
    expect(calls.find(c => c.path.includes('intersection'))!.body).toMatchObject({ target1: 'them.com', target2: 'mine.com' })
    expect(await provider({ relevant_pages: 'daily_cap' }).p.getTopPages('a.com')).toMatchObject({ rows: null, reason: 'daily_cap', available: false })
  })

  it('spends nothing on a bad domain or an unsupported country', async () => {
    const { p, paid } = provider()
    expect((await p.getDomainMetrics('not a domain')).metrics.traffic.reason).toBe('invalid_domain')
    expect((await p.getRankedKeywords('a.com', { location: 'ZZ' })).reason).toBe('unsupported_market')
    expect(paid()).toBe(0)
  })

  it('leaves the date out when the provider will not give one', async () => {
    const r = await provider({ status: 'timeout' }).p.getDomainMetrics('a.com')
    expect(r.metrics.traffic).toMatchObject({ value: 2062.9, asOf: null })
  })
})

describe('spending', () => {
  it('answers a repeat from the cache, and shares one call between simultaneous requests', async () => {
    const { p, paid } = provider()
    const [a, b] = await Promise.all([p.getBacklinks('a.com'), p.getDomainMetrics('www.a.com')])
    expect(paid()).toBe(2) // one summary shared by both, one overview
    expect(a.costUsd + b.costUsd).toBeCloseTo(0.02)
    expect((await p.getDomainMetrics('a.com')).costUsd).toBe(0)
    expect(paid()).toBe(2)
  })

  it('keeps "no data", because it was paid for, but never a failure', async () => {
    const none = provider({ summary: null })
    await none.p.getBacklinks('a.com'); await none.p.getBacklinks('a.com')
    expect(none.paid()).toBe(1)
    const capped = provider({ summary: 'daily_cap' })
    await capped.p.getBacklinks('a.com'); await capped.p.getBacklinks('a.com')
    expect(capped.paid()).toBe(2)
  })

  it('forgets after the configured number of days', async () => {
    let now = 0
    const cached = createCache(memoryStore(() => now), () => 7)
    const load = vi.fn(async () => ({ ok: true as const, data: 1, fetchedAt: '', costUsd: 1 }))
    await cached('k', load); now = 6.9 * 86_400_000; await cached('k', load)
    expect(load).toHaveBeenCalledTimes(1)
    now = 7.1 * 86_400_000; await cached('k', load)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('still answers when the cache is down', async () => {
    const broken = { get: async () => { throw new Error() }, set: async () => { throw new Error() } }
    const load = async () => ({ ok: true as const, data: 1, fetchedAt: '', costUsd: 1 })
    expect(await createCache(broken, () => 7)('k', load)).toMatchObject({ data: 1 })
  })

  it('reads the cache length from config, defaulting to 7 days', () => {
    expect([cacheDays(undefined), cacheDays(''), cacheDays('x'), cacheDays('-1'), cacheDays('3'), cacheDays('0')]).toEqual([7, 7, 7, 7, 3, 0])
  })

  it('makes only the calls the requested fields need', async () => {
    const { p, calls } = provider()
    const m = createMetrics(METRICS_CONFIG, { ...PROVIDERS, dataforseo: p })
    const r = await m.getDomainMetrics('a.com', { fields: ['traffic'] })
    expect(Object.keys(r.metrics)).toEqual(['traffic'])
    expect(calls.some(c => c.path.includes('backlinks'))).toBe(false)
  })
})

describe('registry', () => {
  it('switches one capability by config and keeps each provider\'s own label', async () => {
    const m = createMetrics({ ...METRICS_CONFIG, traffic: 'openweb-ninja' }, { ...PROVIDERS, dataforseo: provider().p })
    const r = await m.getDomainMetrics('a.com')
    expect(r.metrics.traffic).toMatchObject({ value: null, scope: 'total', reason: 'not_implemented' })
    expect(r.metrics.traffic.source).toMatch(/scraped from Similarweb/)
    expect(r.metrics.rankedKeywords).toMatchObject({ value: 1388, source: 'DataForSEO' })
    expect(r.available).toMatchObject({ traffic: false, backlinks: true })
  })

  it.each([seRanking, openWebNinja])('the $id stub never returns a number', async stub => {
    const all = [await stub.getDomainMetrics('a.com'), await stub.getBacklinks('a.com')].flatMap(r => Object.values(r.metrics))
    expect(all.every(m => m.value === null && m.reason === 'not_implemented')).toBe(true)
    expect((await stub.getRankedKeywords('a.com')).keywords).toBeNull()
  })
})

describe('labels', () => {
  const base = { scope: 'organic' as const, source: 'DataForSEO', estimated: true }
  it('says what the number is, whose it is and how old', () => {
    const m = { ...base, value: 1234.6, asOf: '2027-01-05' }
    expect(metricLabel('traffic', m)).toBe('Estimated organic traffic · DataForSEO · as of 2027-01')
    expect(metricText(m)).toBe('1,235')
  })
  it('says not available, and why', () => {
    const m = { ...base, value: null, asOf: null, reason: 'daily_cap' as const }
    expect(metricText(m)).toBe('not available')
    expect(metricLabel('traffic', m)).toContain('not available (daily data limit reached')
  })
  it('normalises domains', () => {
    expect(['http://WWW.a.co.uk/x?y', 'en.wikipedia.org', 'localhost', 'a b.com', ''].map(normalizeDomain))
      .toEqual(['a.co.uk', 'en.wikipedia.org', null, null, null])
  })
})
