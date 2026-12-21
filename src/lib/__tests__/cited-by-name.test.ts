import { describe, expect, it } from 'vitest'
import { citedByName } from '../ai-visibility'

// Google wraps AI Overview sources in google.com/goto redirects (seen 2026-12-21). When one
// will not resolve, the publisher name DataForSEO reports is all that identifies the source.
describe('citedByName', () => {
  it('matches the brand, an alias or the domain name, ignoring case and punctuation', () => {
    expect(citedByName(['Semrush'], 'semrush.com', 'Semrush')).toBe(true)
    expect(citedByName(['Agency Analytics'], 'agencyanalytics.com', 'AgencyAnalytics')).toBe(true)
    expect(citedByName(['Honeyb AI'], 'honeyb.ai', 'Honeyb', ['Honeyb AI'])).toBe(true)
    expect(citedByName(['Optmizly'], 'optmizly.com', 'Optimizly Inc')).toBe(true)
  })

  it('does not credit a brand with a source whose name merely contains it', () => {
    expect(citedByName(['Apple Podcasts'], 'apple.com', 'Apple')).toBe(false)
    expect(citedByName(['Ahrefs'], 'semrush.com', 'Semrush')).toBe(false)
  })

  it('is false with nothing unresolved, and ignores names too short to mean anything', () => {
    expect(citedByName(undefined, 'acme.com', 'Acme')).toBe(false)
    expect(citedByName([], 'acme.com', 'Acme')).toBe(false)
    expect(citedByName(['X'], 'x.com', 'X')).toBe(false)
  })
})
