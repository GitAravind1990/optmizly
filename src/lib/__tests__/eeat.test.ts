import { describe, expect, it } from 'vitest'
import { EEAT_CHECKS, EEAT_SIGNALS, quoteIsIn, scoreEeat } from '../eeat-rubric'

const TEXT = 'On 29 August we ran ten tools through our own audit. It’s **not** perfect:\nAravindraj,\nFounder, Optmizly.'
const QUOTE = 'we ran ten tools through our own audit'

/** Points for E1..T4 in order, all quoting words that are really there. */
const reply = (points: unknown[], quote: unknown = QUOTE) => ({
  summary: 's',
  checks: Object.fromEntries(EEAT_CHECKS.map((c, i) => [c.id, { points: points[i], quote: points[i] ? quote : '' }])),
  recommendations: ['a'],
})
const scores = (p: unknown[]) => {
  const r = scoreEeat(reply(p), TEXT)!
  return [...EEAT_SIGNALS.map(s => r.dimensions[s.key].score), r.overall]
}

describe('the rubric', () => {
  it('has four checks per signal and weights that sum to 100', () => {
    for (const s of EEAT_SIGNALS) expect(EEAT_CHECKS.filter(c => c.signal === s.key)).toHaveLength(4)
    expect(EEAT_SIGNALS.reduce((n, s) => n + s.weight, 0)).toBe(100)
  })

  it('reproduces the three posts scored by hand in the draft', () => {
    expect(scores([2, 2, 2, 2, 1, 2, 2, 2, 0, 0, 2, 0, 1, 2, 2, 2])).toEqual([100, 88, 25, 88, 78])
    expect(scores([0, 0, 0, 0, 1, 2, 2, 2, 2, 0, 0, 0, 1, 2, 2, 1])).toEqual([0, 88, 25, 75, 53])
    expect(scores([0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 2, 1, 0])).toEqual([0, 50, 0, 38, 25])
  })
})

describe('quoteIsIn', () => {
  it('ignores case, punctuation, markdown and line breaks', () => {
    expect(quoteIsIn(TEXT, "it's not perfect")).toBe(true)
    expect(quoteIsIn(TEXT, 'Aravindraj, Founder, Optmizly')).toBe(true)
    expect(quoteIsIn(TEXT, 'we ran ten tools ... our own audit')).toBe(true)
  })

  it('rejects invented, partial-word and near-empty quotes', () => {
    expect(quoteIsIn(TEXT, 'we ran twelve tools')).toBe(false)
    expect(quoteIsIn(TEXT, 'ools through our')).toBe(false)
    for (const q of ['', '...', 'we', '"“”"']) expect(quoteIsIn(TEXT, q)).toBe(false)
  })
})

describe('scoreEeat', () => {
  const all = (n: unknown) => EEAT_CHECKS.map(() => n)

  it('gives no points for a quote that is not on the page', () => {
    const r = reply(all(2))
    r.checks.E1.quote = 'I have twenty years of experience'
    const d = scoreEeat(r, TEXT)!.dimensions.experience
    expect(d.score).toBe(75)
    expect(d.checks[0]).toMatchObject({ points: 0, quote: '' })
    expect(d.finding).toBe('Not found: first-hand involvement.')
  })

  it('refuses a reply whose quotes are mostly invented', () => {
    expect(scoreEeat(reply(all(2), 'words that are nowhere here'), TEXT)).toBeNull()
  })

  it('refuses a missing or unusable check, and accepts quoted numbers', () => {
    for (const bad of [undefined, null, '', 'high', 3, 1.5, -1]) {
      expect(scoreEeat(reply([...all(1).slice(1), bad]), TEXT)).toBeNull()
    }
    expect(scoreEeat(null, TEXT)).toBeNull()
    expect(scoreEeat({ summary: 's' }, TEXT)).toBeNull()
    expect(scores(all('1'))).toEqual([50, 50, 50, 50, 50])
  })

  it('ignores any score the model volunteers', () => {
    expect(scoreEeat({ ...reply(all(0)), overall: 90 }, TEXT)!.overall).toBe(0)
  })
})
