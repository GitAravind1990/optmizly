import type { PromptOutcome, SurfaceOutcome } from '@/lib/ai-visibility'
import { toHost } from '@/lib/ai-presence/derive'
import { NEVER_COMPETITOR } from '@/lib/ai-presence/config'

/**
 * A finished scan, read as gaps instead of totals.
 *
 * Counts queries, never mentions: one answer that says a name nine times is one query won. The
 * results screen and the client report both read this, so the two cannot disagree.
 */

export type PromptSource = 'search-console' | 'ranked-keywords' | 'keywords'

export type SurfaceRead = {
  label: 'AI Overview' | 'AI Mode'
  /** `unchecked` is a failed lookup, `no-answer` is Google showing no AI answer. */
  state: 'answered' | 'no-answer' | 'unchecked'
  mentions: number
  cited: boolean
  /** Other sites the answer cited, whether or not it cited this one too. */
  rivals: string[]
}

export type QueryRead = {
  query: string
  named: boolean
  cited: boolean
  /** A competitor was cited, and this brand was neither named nor cited on either surface. */
  losing: boolean
  /** What happened overall: one answered surface is enough to read the query. */
  state: SurfaceRead['state']
  /** Sites cited where this one was not. Empty when it was cited anywhere. */
  instead: string[]
  surfaces: [SurfaceRead, SurfaceRead]
}

export type GapReport = {
  total: number
  named: number
  cited: number
  losing: number
  /** Not named, not cited, and no competitor cited either, by reason. */
  noAnswer: number
  unchecked: number
  absent: number
  /** Losing queries first, otherwise in the order they were checked. */
  queries: QueryRead[]
  /** Queries each competitor was cited in, including ones this brand appears in too. */
  competitors: Array<{ domain: string; queries: number }>
  /** Older scans stored Google's redirect address where the real source should be. */
  hasUnknownSources: boolean
}

const isOn = (host: string, site: string) => host === site || host.endsWith(`.${site}`)

/** Google's own hosts are either that redirect or Google itself, and neither is a rival. */
const isPlatform = (host: string) =>
  isOn(host, 'google.com') || [...NEVER_COMPETITOR].some(site => isOn(host, site))

export function gapReport(outcomes: PromptOutcome[], domain: string | null): GapReport {
  const own = toHost(domain)
  let hasUnknownSources = false
  const seenIn = new Map<string, number>()

  const read = (label: SurfaceRead['label'], s: SurfaceOutcome | null): SurfaceRead => {
    if (s === null) return { label, state: 'unchecked', mentions: 0, cited: false, rivals: [] }
    if (!s.answerPresent) return { label, state: 'no-answer', mentions: 0, cited: false, rivals: [] }
    const hosts = [...new Set(s.citedDomains.map(toHost).filter((h): h is string => !!h))]
    if (hosts.includes('google.com')) hasUnknownSources = true
    return {
      label,
      state: 'answered',
      mentions: s.mentions,
      cited: s.cited,
      rivals: hosts.filter(h => !isPlatform(h) && !(own && isOn(h, own))),
    }
  }

  const queries = outcomes.map((o): QueryRead => {
    const surfaces: QueryRead['surfaces'] = [read('AI Overview', o.aiOverview), read('AI Mode', o.aiMode)]
    const named = surfaces.some(s => s.mentions > 0)
    const cited = surfaces.some(s => s.cited)
    const rivals = [...new Set(surfaces.flatMap(s => s.rivals))]
    for (const r of rivals) seenIn.set(r, (seenIn.get(r) ?? 0) + 1)
    // A query with one failed lookup and no answer on the other is unknown, not unanswered.
    const state = (['answered', 'unchecked'] as const).find(x => surfaces.some(s => s.state === x)) ?? 'no-answer'
    return { query: o.prompt, named, cited, losing: !named && !cited && rivals.length > 0, state, instead: cited ? [] : rivals, surfaces }
  })

  const rest = queries.filter(q => !q.named && !q.cited && !q.losing)

  return {
    total: queries.length,
    named: queries.filter(q => q.named).length,
    cited: queries.filter(q => q.cited).length,
    losing: queries.filter(q => q.losing).length,
    absent: rest.filter(q => q.state === 'answered').length,
    unchecked: rest.filter(q => q.state === 'unchecked').length,
    noAnswer: rest.filter(q => q.state === 'no-answer').length,
    queries: [...queries.filter(q => q.losing), ...queries.filter(q => !q.losing)],
    competitors: [...seenIn.entries()]
      .map(([domain, queries]) => ({ domain, queries }))
      .sort((a, b) => b.queries - a.queries || a.domain.localeCompare(b.domain)),
    hasUnknownSources,
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "you rank for" only when that is how the queries were chosen. A topic scan is not that. */
export function queriesPhrase(n: number, source: PromptSource, who = 'you'): string {
  const noun = n === 1 ? 'query' : 'queries'
  if (source === 'keywords') return `${n} ${noun} checked`
  return `${n} ${noun} ${who} ${who === 'you' ? 'rank' : 'ranks'} for`
}

/** The headline. `who` is "you" on screen and the brand in a report for its owner. */
export function gapSentence(g: GapReport, source: PromptSource, who = 'you'): string {
  const them = who === 'you' ? 'you' : 'it'
  const lost =
    g.losing === 0 ? 'None are going to competitors.'
    : g.named + g.cited === 0 ? `Competitors are winning ${g.losing} of them.`
    : `The other ${g.losing} ${g.losing === 1 ? 'is' : 'are'} going to competitors.`
  return `Google’s AI answers name ${who} in ${g.named} of the ${queriesPhrase(g.total, source, them)}, and cite ${them} in ${g.cited}. ${lost}`
}

/** Accounts for every query the headline does not, so its numbers can be added up. */
export function gapRemainder(g: GapReport): string | null {
  const parts = [
    g.noAnswer && `${plural(g.noAnswer, 'query', 'queries')} had no AI answer`,
    g.absent && `${plural(g.absent, 'query was', 'queries were')} answered without citing a competitor we could identify`,
    g.unchecked && `${plural(g.unchecked, 'query', 'queries')} could not be checked`,
  ].filter(Boolean)
  return parts.length ? `${parts.join(', ')}.` : null
}

/** Why a scan has no gap to show, or null when it does. "0 of 25" would read as a finding. */
export function emptyReason(g: GapReport): { title: string; body: string } | null {
  if (g.queries.some(q => q.state === 'answered')) return null
  if (g.unchecked > 0) return {
    title: 'We couldn’t read Google’s AI answers for this scan',
    body: 'The lookups did not complete, so there is no result to show. This says nothing about the site. Please run the scan again later.',
  }
  return {
    title: 'Google showed no AI answers for these queries',
    body: 'With no AI answer there is nobody to be named, so there is no gap to report. Google adds AI answers to more searches over time, so it is worth checking again.',
  }
}

/** What is known about Google rank without another lookup: ranked keywords are picked from the
 *  top 10, Search Console has a measured average, and a topic says nothing about rank. */
export function rankLabel(query: string, source: PromptSource, ranks: Record<string, number>): string {
  if (source === 'ranked-keywords') return 'Top 10'
  const r = ranks[query]
  return source === 'search-console' && r ? r.toFixed(1) : '—'
}

/** Which surfaces the row was read from, naming any that could not be. */
export function surfacesText(q: QueryRead): string {
  return q.surfaces
    .filter(s => s.state !== 'no-answer')
    .map(s => (s.state === 'unchecked' ? `${s.label} not checked` : s.label))
    .join(', ') || '—'
}
