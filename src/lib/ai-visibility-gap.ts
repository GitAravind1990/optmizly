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
  /** Other sites cited in an answer that did not cite this one. */
  citedInstead: string[]
}

export type QueryRead = {
  query: string
  named: boolean
  cited: boolean
  /** A competitor was cited, and this brand was neither named nor cited on either surface. */
  losing: boolean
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
  competitors: Array<{ domain: string; won: number }>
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
  const wins = new Map<string, number>()

  const read = (label: SurfaceRead['label'], s: SurfaceOutcome | null): SurfaceRead => {
    if (s === null) return { label, state: 'unchecked', mentions: 0, cited: false, citedInstead: [] }
    if (!s.answerPresent) return { label, state: 'no-answer', mentions: 0, cited: false, citedInstead: [] }
    const hosts = [...new Set(s.citedDomains.map(toHost).filter((h): h is string => !!h))]
    if (hosts.includes('google.com')) hasUnknownSources = true
    return {
      label,
      state: 'answered',
      mentions: s.mentions,
      cited: s.cited,
      citedInstead: s.cited ? [] : hosts.filter(h => !isPlatform(h) && !(own && isOn(h, own))),
    }
  }

  const queries = outcomes.map((o): QueryRead => {
    const surfaces: QueryRead['surfaces'] = [read('AI Overview', o.aiOverview), read('AI Mode', o.aiMode)]
    const named = surfaces.some(s => s.mentions > 0)
    const cited = surfaces.some(s => s.cited)
    const rivals = new Set(surfaces.flatMap(s => s.citedInstead))
    const losing = !named && !cited && rivals.size > 0
    if (losing) for (const r of rivals) wins.set(r, (wins.get(r) ?? 0) + 1)
    return { query: o.prompt, named, cited, losing, surfaces }
  })

  const rest = queries.filter(q => !q.named && !q.cited && !q.losing)
  const answered = (q: QueryRead) => q.surfaces.some(s => s.state === 'answered')
  const failed = (q: QueryRead) => q.surfaces.some(s => s.state === 'unchecked')

  return {
    total: queries.length,
    named: queries.filter(q => q.named).length,
    cited: queries.filter(q => q.cited).length,
    losing: queries.filter(q => q.losing).length,
    absent: rest.filter(answered).length,
    // A query with one failed lookup and no answer on the other is unknown, not unanswered.
    unchecked: rest.filter(q => !answered(q) && failed(q)).length,
    noAnswer: rest.filter(q => !answered(q) && !failed(q)).length,
    queries: [...queries.filter(q => q.losing), ...queries.filter(q => !q.losing)],
    competitors: [...wins.entries()]
      .map(([domain, won]) => ({ domain, won }))
      .sort((a, b) => b.won - a.won || a.domain.localeCompare(b.domain)),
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

/** What is known about Google rank without another lookup: ranked keywords are picked from the
 *  top 10, Search Console has a measured average, and a topic says nothing about rank. */
export function rankLabel(query: string, source: PromptSource, ranks: Record<string, number>): string {
  if (source === 'ranked-keywords') return 'Top 10'
  const r = ranks[query]
  return source === 'search-console' && r ? r.toFixed(1) : '—'
}
