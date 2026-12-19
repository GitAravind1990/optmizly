/**
 * The E-E-A-T rubric: the one copy of the checks, their weights, and the arithmetic.
 *
 * The model used to pick each score out of 100 with no criteria, and one guide went from 55 to
 * 41 after a small wording change to the prompt and one added sentence. Now it answers fixed
 * checks and quotes the words that earned each point; this file confirms the words are really in
 * the text and adds up. The prompt, both result screens, the exports and /methodology all read
 * from CHECKS, so what we publish is what runs.
 *
 * Imported by client and server code, so nothing server-only belongs here.
 */

/** How much of the submitted text the model reads. The pages and /privacy print this figure. */
export const EEAT_ANALYSED_CHARS = 8_000

/** Google's rater guidelines (section 3.4) call Trust the most important of the four. */
export const EEAT_SIGNALS = [
  { key: 'experience', label: 'Experience', weight: 20, blurb: 'Has the author done this?' },
  { key: 'expertise', label: 'Expertise', weight: 20, blurb: 'Do they know the subject?' },
  { key: 'authoritativeness', label: 'Authoritativeness', weight: 20, blurb: 'Signs on the page that others would rely on it' },
  { key: 'trustworthiness', label: 'Trustworthiness', weight: 40, blurb: 'Can a reader rely on it?' },
] as const

export type EeatSignal = (typeof EEAT_SIGNALS)[number]['key']

/** `one` and `two` say what earns that many points. Zero is always "not in the text". */
export const EEAT_CHECKS = [
  { id: 'E1', signal: 'experience', label: 'First-hand involvement', one: 'The author claims it in general terms', two: 'The author says what they did, and when, where or on what' },
  { id: 'E2', signal: 'experience', label: 'Own result', one: 'Mentions an outcome of their own', two: 'Gives a specific number or observation of their own' },
  { id: 'E3', signal: 'experience', label: 'Process shown', one: 'Describes part of how they did it', two: 'Describes it fully enough for someone to repeat' },
  { id: 'E4', signal: 'experience', label: 'Problems met', one: 'Mentions a difficulty they had', two: 'Says what went wrong or surprised them, and what they did' },
  { id: 'X1', signal: 'expertise', label: 'Author background', one: 'Names the author and a role', two: 'Gives experience or a qualification relevant to this topic' },
  { id: 'X2', signal: 'expertise', label: 'Explains why', one: 'Gives a reason for some of the advice', two: 'Gives reasons for most of the main advice' },
  { id: 'X3', signal: 'expertise', label: 'Usable detail', one: 'Has some specifics', two: 'Has steps, examples or figures a reader could act on' },
  { id: 'X4', signal: 'expertise', label: 'Exceptions', one: 'Gives one general caveat', two: 'Says when the advice does not apply, or what changes it' },
  { id: 'A1', signal: 'authoritativeness', label: 'Recognised sources', one: 'Credits an organisation in general, such as "Google says"', two: 'Names a specific document, study or page' },
  { id: 'A2', signal: 'authoritativeness', label: 'Outside voices', one: 'Mentions another expert or publication', two: 'Quotes or describes what they said' },
  { id: 'A3', signal: 'authoritativeness', label: 'Something to cite', one: 'Offers an original idea or framework', two: 'Offers original data, a test or a case study' },
  { id: 'A4', signal: 'authoritativeness', label: 'Recognition', one: 'Mentions clients, press or awards in general', two: 'Names one that a reader could check' },
  { id: 'T1', signal: 'trustworthiness', label: 'Claims supported', one: 'Some main claims have a named source or evidence of their own', two: 'Most main claims do' },
  { id: 'T2', signal: 'trustworthiness', label: 'Who is behind it', one: 'Names an author or an organisation', two: 'Names both' },
  { id: 'T3', signal: 'trustworthiness', label: 'Dates', one: 'Shows a date for the page', two: 'Also dates the facts that will age' },
  { id: 'T4', signal: 'trustworthiness', label: 'Limits and interests', one: 'Has a caveat or a disclosure', two: 'Says plainly what it cannot show, or why the author may be biased' },
] as const satisfies readonly { id: string; signal: EeatSignal; label: string; one: string; two: string }[]

export const MAX_POINTS = 2
const POINTS_PER_SIGNAL = (EEAT_CHECKS.length / EEAT_SIGNALS.length) * MAX_POINTS

export interface EeatCheckResult {
  id: string
  label: string
  points: 0 | 1 | 2
  /** The words from the page that earned the points. Empty at zero. */
  quote: string
}

export interface EeatDimension {
  score: number
  finding: string
  checks: EeatCheckResult[]
}

export interface EeatResult {
  /** Weighted from the four signals here, never chosen by the model. */
  overall: number
  summary: string
  dimensions: Record<EeatSignal, EeatDimension>
  recommendations: string[]
}

/** Letters and digits only. A browser's line breaks, curly quotes and markdown marks all differ
 *  between the page and the reply without the words being any different. */
const normalise = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Shorter than this and a "quote" would match almost any text. */
const MIN_QUOTE_CHARS = 6

/** True if every part of the quote is in the text. Models shorten a long quote with "...". */
export function quoteIsIn(text: string, quote: string): boolean {
  const haystack = ` ${normalise(text)} `
  const parts = quote.split(/\.{3}|…/).map(normalise).filter(Boolean)
  return parts.join(' ').length >= MIN_QUOTE_CHARS && parts.every(p => haystack.includes(` ${p} `))
}

/** Built from the checks and not written by the model, so it cannot disagree with the score. */
function findingFor(checks: EeatCheckResult[]): string {
  const missing = checks.filter(c => c.points === 0).map(c => c.label.toLowerCase())
  const partial = checks.filter(c => c.points === 1).map(c => c.label.toLowerCase())
  if (!missing.length && !partial.length) return 'Every check was met in full.'
  return [
    missing.length ? `Not found: ${missing.join(', ')}.` : '',
    partial.length ? `Partly there: ${partial.join(', ')}.` : '',
  ].filter(Boolean).join(' ')
}

/**
 * The finished result from a model reply, or null if it is not usable.
 *
 * Null for a missing check, not zero: a truncated reply is repaired upstream and arrives with
 * fields absent, and that is our failure, not the page's. Null too when the model paraphrased
 * most of its quotes, because marking them all down would blame the page for it.
 */
export function scoreEeat(raw: unknown, analysedText: string): EeatResult | null {
  const r = (raw ?? {}) as Partial<Record<string, unknown>>
  const given = (r.checks ?? {}) as Record<string, { points?: unknown; quote?: unknown } | null | undefined>

  let claimed = 0
  let unproven = 0
  const results: (EeatCheckResult & { signal: EeatSignal })[] = []
  for (const { id, label, signal } of EEAT_CHECKS) {
    const v = given[id]?.points
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
    if (n !== 0 && n !== 1 && n !== 2) return null
    const q = given[id]?.quote
    const quote = typeof q === 'string' ? q.trim() : ''
    const proven = n > 0 && quoteIsIn(analysedText, quote)
    if (n > 0) claimed++
    if (n > 0 && !proven) unproven++
    results.push({ id, label, signal, points: proven ? n : 0, quote: proven ? quote : '' })
  }
  if (unproven >= 3 && unproven > claimed / 2) return null

  const dimensions = {} as EeatResult['dimensions']
  let weighted = 0
  for (const { key, weight } of EEAT_SIGNALS) {
    const checks = results.filter(c => c.signal === key).map(({ id, label, points, quote }) => ({ id, label, points, quote }))
    const points = checks.reduce((sum, c) => sum + c.points, 0)
    dimensions[key] = { score: Math.round((points / POINTS_PER_SIGNAL) * 100), finding: findingFor(checks), checks }
    // From the points, not the rounded score, so rounding is not applied twice.
    weighted += points * weight
  }

  return {
    overall: Math.round(weighted / POINTS_PER_SIGNAL),
    summary: typeof r.summary === 'string' ? r.summary : '',
    dimensions,
    recommendations: Array.isArray(r.recommendations)
      ? r.recommendations.filter((x): x is string => typeof x === 'string' && !!x.trim())
      : [],
  }
}

/** What each number of points means on a result. The exports have to say it in words. */
export const POINTS_LABEL: Record<EeatCheckResult['points'], string> = {
  0: 'Not found',
  1: 'Partly there',
  2: 'Met',
}
