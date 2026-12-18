import { describe, expect, it } from 'vitest'
import { SCORE_DIMS, gradeFor, scoreContent } from '../content-score'

const all = (n: unknown) => Object.fromEntries(SCORE_DIMS.map(d => [d.key, n]))

describe('scoreContent', () => {
  it('has weights that sum to 100', () => {
    expect(SCORE_DIMS.reduce((a, d) => a + d.weight, 0)).toBe(100)
  })

  it('weights each dimension by what the dashboard shows', () => {
    for (const d of SCORE_DIMS) {
      expect(scoreContent({ ...all(0), [d.key]: 100 })?.overall).toBe(d.weight)
    }
  })

  it('accepts quoted numbers and clamps out-of-range ones', () => {
    expect(scoreContent(all('72'))?.overall).toBe(72)
    expect(scoreContent(all(140))?.overall).toBe(100)
    expect(scoreContent(all(-5))?.overall).toBe(0)
  })

  it('refuses a missing or unusable dimension instead of scoring it zero', () => {
    const partial = all(80)
    delete partial.eeat_signals
    expect(scoreContent(partial)).toBeNull()
    for (const bad of [null, '', 'high', undefined]) {
      expect(scoreContent({ ...all(80), eeat_signals: bad })).toBeNull()
    }
    expect(scoreContent(undefined)).toBeNull()
  })
})

describe('gradeFor', () => {
  it('changes exactly at each band', () => {
    expect([100, 90, 89, 80, 79, 70, 69, 55, 54, 0].map(gradeFor).join('')).toBe('SSAABBCCDD')
  })
})
