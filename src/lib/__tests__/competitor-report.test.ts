import { describe, expect, it } from 'vitest'
import { encodeSnapshot, legacyInt, readReport, type Row, type Snapshot } from '../competitor-report'
import { metric, unavailable } from '../metrics/metric'

const ALL_REAL = { authority: true, traffic: true, backlinks: true, backlinksDetail: true, keywords: true, pages: true, gaps: true }

/** An old row: plausible numbers in every column, whether or not they were measured. */
const oldRow = (dataQuality: unknown, over: Partial<Row> = {}): Row => ({
  id: 'a', domainName: 'example.com', userDomain: 'mine.com', lastAnalyzedAt: '2026-10-05T10:00:00.000Z',
  estimatedTraffic: 23456, domainAuthority: 61, backlinksTotal: 1999, keywordCount: 777,
  topKeywords: JSON.stringify([{ keyword: 'seo tools', position: 1, volume: 4321, traffic: 88 }]),
  topPages: JSON.stringify([{ title: 'Pricing', url: '/pricing', traffic: 3518 }]),
  topBacklinks: JSON.stringify([{ domain: 'forbes.com', links: 12, da: 93 }]),
  gapKeywords: JSON.stringify([{ keyword: 'ai seo tools', volume: 2468, difficulty: 33 }]),
  missingEntities: JSON.stringify(['Topical authority']),
  contentOpps: JSON.stringify([{ title: 'Write this', opportunity: 'why', traffic: 2468 }]),
  aiInsights: JSON.stringify({ strengths: ['Strong backlink profile'], threatLevel: 'high' }),
  dataQuality: typeof dataQuality === 'string' ? dataQuality : JSON.stringify(dataQuality),
  ...over,
})

describe('old reports', () => {
  it.each([['no flag set', {}], ['estimated', 'estimated'], ['high', 'high'], ['junk', '{oops'], ['null', 'null'], ['empty', '']])(
    'lets no stand-in number through when nothing was measured (%s)', (_, flags) => {
      const r = readReport(oldRow(flags))
      for (const m of Object.values(r.metrics)) expect(m).toMatchObject({ value: null, reason: 'not_measured' })
      for (const l of [r.topKeywords, r.topReferrers, r.topPages, r.keywordGaps]) expect(l.rows).toBeNull()
      expect(JSON.stringify(r)).not.toMatch(/23456|4321|3518|1999|2468|777|forbes|seo tools|Strong backlink|Write this/)
      expect(r.insightsWithheld).toBe(true)
    })

  it('keeps what was measured, field by field', () => {
    const r = readReport(oldRow({ ...ALL_REAL, traffic: false, gaps: false }))
    expect(r.metrics.traffic.value).toBeNull()
    expect(r.metrics.backlinks).toMatchObject({ value: 1999, asOf: '2026-10-05', source: 'DataForSEO' })
    expect(r.topKeywords.rows![0].searchVolume.value).toBe(4321)
    expect(r.keywordGaps.rows).toBeNull()
    expect(r.insights).toBeNull()
  })

  it('keeps the notes only when every figure behind them was measured', () => {
    const r = readReport(oldRow(ALL_REAL))
    expect(r.insights?.threatLevel).toBe('high')
    expect(r.contentOpps[0].searchVolume?.value).toBe(2468)
    expect(r.insightsWithheld).toBe(false)
  })

  it('does not show an old 0 as a measurement', () => {
    expect(readReport(oldRow(ALL_REAL, { estimatedTraffic: 0 })).metrics.traffic.value).toBeNull()
  })

  it('marks old ratings as the earlier scale, and names the vendor of the day', () => {
    const r = readReport(oldRow('partial-real', { lastAnalyzedAt: '2026-08-01T00:00:00.000Z' }))
    expect(r.metrics.domainRating).toMatchObject({ value: 61, source: 'OpenPageRank' })
    expect(r.earlierRatingScale).toBe(true)
  })
})

describe('new reports', () => {
  const meta = { source: 'DataForSEO', scope: null, estimated: false }
  const snapshot: Snapshot = {
    metrics: {
      traffic: unavailable({ ...meta, scope: 'organic', estimated: true }, 'timeout'),
      rankedKeywords: metric(meta, 12, '2026-12-29'), backlinks: metric(meta, 32_120_000_000, '2027-01-01'),
      referringDomains: metric(meta, 5, '2027-01-01'), domainRating: metric(meta, 89, '2027-01-01'),
    },
    backlinksChange: { value: -4, since: '2026-12-01' },
    topKeywords: { rows: null, reason: 'timeout' }, topReferrers: { rows: [] }, topPages: { rows: null, reason: 'no_data' },
    keywordGaps: { rows: null, reason: 'not_requested' },
  }

  it('come back from the row exactly as they were measured', () => {
    // The columns cannot be null, so they hold 0. None of that may be read.
    const row = oldRow(encodeSnapshot(snapshot), { estimatedTraffic: 0, contentOpps: '[]' })
    const r = readReport(row)
    expect(r).toMatchObject(snapshot)
    expect(r.metrics.traffic).toMatchObject({ value: null, reason: 'timeout' })
    expect(r.earlierRatingScale).toBe(false)
  })

  it('fit a backlink count too big for the old column without losing the real one', () => {
    expect(legacyInt(snapshot.metrics.backlinks)).toBe(2_147_483_647)
    expect(legacyInt(snapshot.metrics.traffic)).toBe(0)
  })
})
