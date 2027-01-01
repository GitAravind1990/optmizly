import { metric, unavailable } from './metrics/metric'
import type {
  DomainMetricField, KeywordGapRow, Metric, RankedKeywordRow, ReferringDomainRow, TopPageRow, UnavailableReason,
} from './metrics/types'

/**
 * A Competitor Spy report, as the screens and both exports read it.
 *
 * Until 2027-01 this tool saved seeded random numbers wherever a lookup failed, and a flag
 * beside each saying so. Those numbers are still in old rows. This is the only reader of a row,
 * and it turns every one of them into "not available", so none can reach a screen or a file.
 */

export type Listing<Row> = { rows: Row[] | null; reason?: UnavailableReason }
export type Insights = { strengths?: string[]; weaknesses?: string[]; topOpportunity?: string; threatLevel?: string }
/** `searchVolume` is the measured volume of the keyword the idea targets, when it targets one. */
export type ContentOpp = { title: string; opportunity: string; searchVolume: Metric | null }

/** What the analyze route stores. */
export type Snapshot = {
  metrics: Record<DomainMetricField, Metric>
  /** Against the same user's previous report on this domain. Null when there isn't one. */
  backlinksChange: { value: number; since: string } | null
  topKeywords: Listing<RankedKeywordRow>
  topReferrers: Listing<ReferringDomainRow>
  topPages: Listing<TopPageRow>
  keywordGaps: Listing<KeywordGapRow>
}

export type CompetitorReport = Snapshot & {
  id: string
  domainName: string
  /** The user's own domain, which the keyword gaps are measured against. */
  userDomain: string | null
  analyzedAt: string
  /** The rating in this report is on a scale we no longer use. Do not compare it with new ones. */
  earlierRatingScale: boolean
  insights: Insights | null
  missingEntities: string[]
  contentOpps: ContentOpp[]
  /** AI notes exist but were written from made-up numbers, so they are left out. */
  insightsWithheld: boolean
}

/** The CompetitorAnalysis columns used here. Dates arrive as strings once a row has been JSON. */
export type Row = {
  id: string
  domainName: string
  userDomain: string | null
  lastAnalyzedAt: Date | string
  estimatedTraffic: number
  domainAuthority: number
  backlinksTotal: number
  keywordCount: number
  topKeywords: string
  topPages: string
  topBacklinks: string
  gapKeywords: string
  missingEntities: string
  contentOpps: string
  aiInsights: string | null
  dataQuality: string
}

function parse<T>(raw: string | null, fallback: T): T {
  try {
    return (raw ? JSON.parse(raw) : null) ?? fallback
  } catch {
    return fallback
  }
}

/** The Snapshot goes in `dataQuality`, a free-text column, so no migration is needed. */
export const encodeSnapshot = (s: Snapshot): string => JSON.stringify({ v: 2, ...s })

type OldFlags = Partial<Record<'authority' | 'traffic' | 'backlinks' | 'backlinksDetail' | 'keywords' | 'pages' | 'gaps', boolean>>

/** 'partial-real' is from before the flags were JSON, when only the rating could be real. */
function oldFlags(raw: string): OldFlags {
  const parsed = parse<OldFlags | null>(raw, null)
  return parsed && typeof parsed === 'object' ? parsed : { authority: raw === 'partial-real' }
}

/** The day ratings moved from OpenPageRank to DataForSEO. */
const DATAFORSEO_RATINGS = '2026-09-23'

export function readReport(row: Row): CompetitorReport {
  const analyzedAt = new Date(row.lastAnalyzedAt).toISOString()
  const base = {
    id: row.id,
    domainName: row.domainName,
    userDomain: row.userDomain,
    analyzedAt,
    missingEntities: parse<string[]>(row.missingEntities, []),
    insights: parse<Insights | null>(row.aiInsights, null),
  }

  const stored = parse<(Snapshot & { v?: number }) | null>(row.dataQuality, null)
  if (stored?.v === 2) {
    return {
      ...base,
      metrics: stored.metrics,
      backlinksChange: stored.backlinksChange,
      topKeywords: stored.topKeywords,
      topReferrers: stored.topReferrers,
      topPages: stored.topPages,
      keywordGaps: stored.keywordGaps,
      earlierRatingScale: false,
      contentOpps: parse<ContentOpp[]>(row.contentOpps, []),
      insightsWithheld: false,
    }
  }

  const real = oldFlags(row.dataQuality)
  const asOf = analyzedAt.slice(0, 10)
  const meta = (estimated: boolean, scope: 'organic' | null = null) => ({ source: 'DataForSEO', scope, estimated })
  const ratingMeta = { ...meta(true), source: asOf < DATAFORSEO_RATINGS ? 'OpenPageRank' : 'DataForSEO' }
  // A failed field was stored as 0 in places, so an old 0 cannot be told from a missing value.
  const old = (ok: boolean | undefined, m: ReturnType<typeof meta>, value: number): Metric =>
    ok && value ? metric(m, value, asOf) : unavailable(m, 'not_measured')
  const rows = <T, R>(ok: boolean | undefined, raw: string, map: (x: T) => R): Listing<R> =>
    ok ? { rows: parse<T[]>(raw, []).map(map) } : { rows: null, reason: 'not_measured' }

  const ratingReal = real.authority
  // The notes were written from all of these at once. One invented input spoils the lot.
  const trusted = !!(real.traffic && real.backlinks && real.keywords && ratingReal)
  return {
    ...base,
    metrics: {
      traffic: old(real.traffic, meta(true, 'organic'), row.estimatedTraffic),
      rankedKeywords: old(real.keywords, meta(true, 'organic'), row.keywordCount),
      backlinks: old(real.backlinks, meta(false), row.backlinksTotal),
      referringDomains: unavailable(meta(false), 'not_measured'),
      domainRating: old(ratingReal, ratingMeta, row.domainAuthority),
    },
    backlinksChange: null,
    topKeywords: rows(real.keywords, row.topKeywords, (k: { keyword: string; position: number; volume: number; traffic: number }) => ({
      keyword: k.keyword,
      position: old(true, meta(false, 'organic'), k.position),
      searchVolume: old(true, meta(true), k.volume),
      traffic: old(true, meta(true, 'organic'), k.traffic),
    })),
    topReferrers: rows(real.backlinksDetail, row.topBacklinks, (b: { domain: string; links: number; da: number }) => ({
      domain: b.domain,
      backlinks: old(true, meta(false), b.links),
      domainRating: old(true, meta(true), b.da),
    })),
    topPages: rows(real.pages, row.topPages, (p: { url: string; traffic: number }) => ({
      url: p.url, traffic: old(true, meta(true, 'organic'), p.traffic),
    })),
    keywordGaps: rows(real.gaps, row.gapKeywords, (g: { keyword: string; volume: number; difficulty: number }) => ({
      keyword: g.keyword,
      searchVolume: old(true, meta(true), g.volume),
      difficulty: old(true, meta(true), g.difficulty),
    })),
    earlierRatingScale: true,
    insights: trusted ? base.insights : null,
    missingEntities: trusted ? base.missingEntities : [],
    contentOpps: trusted
      ? parse<Array<{ title: string; opportunity: string; traffic: number }>>(row.contentOpps, []).map(o => ({
          title: o.title, opportunity: o.opportunity,
          searchVolume: real.gaps && o.traffic ? old(true, meta(true), o.traffic) : null,
        }))
      : [],
    insightsWithheld: !trusted && base.insights !== null,
  }
}

/**
 * The biggest number the INTEGER columns hold. facebook.com has tens of billions of backlinks,
 * which used to fail the save. The exact figure is in the snapshot, the only copy that is read.
 */
const INT4_MAX = 2_147_483_647
export const legacyInt = (m: Metric): number => Math.min(INT4_MAX, Math.round(m.value ?? 0))
