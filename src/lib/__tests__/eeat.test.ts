import { describe, expect, it } from 'vitest'
import { finaliseEeat } from '../eeat'

const reply = (scores: unknown[], extra = {}) => ({
  overall: 65,
  summary: 's',
  dimensions: Object.fromEntries(
    ['experience', 'expertise', 'authoritativeness', 'trustworthiness'].map((k, i) => [k, { score: scores[i], finding: 'f' }]),
  ),
  recommendations: ['a'],
  ...extra,
})

describe('finaliseEeat', () => {
  it('averages the four scores and ignores an overall from the model', () => {
    expect(finaliseEeat(reply([60, 55, 50, 55]))?.overall).toBe(55)
    expect(finaliseEeat(reply([50, 55, 60, 55]))?.overall).toBe(55)
  })

  it('accepts quoted numbers and clamps out-of-range ones', () => {
    expect(finaliseEeat(reply(['80', 80, 80, 80]))?.overall).toBe(80)
    expect(finaliseEeat(reply([140, 100, 100, -5]))?.overall).toBe(75)
  })

  it('refuses a reply with a missing or unusable score', () => {
    for (const bad of [undefined, null, '', 'high']) expect(finaliseEeat(reply([60, 55, 50, bad]))).toBeNull()
    expect(finaliseEeat({ summary: 's' })).toBeNull()
    expect(finaliseEeat(null)).toBeNull()
  })

  it('keeps the scores when only the suggestions are missing', () => {
    expect(finaliseEeat(reply([60, 60, 60, 60], { recommendations: undefined }))).toMatchObject({ overall: 60, recommendations: [] })
  })
})
