import { describe, expect, it } from 'vitest'
import { scrubAuditUrl, scrubDeep } from '../analytics-scrub'

const BASE = 'https://optmizly.com/tools/ai-search-readiness'
const AUDITED = encodeURIComponent('https://secret.example/page?a=1&b=2')

describe('scrubAuditUrl', () => {
  it('removes the address and keeps the other parameters', () => {
    expect(scrubAuditUrl(`${BASE}?url=${AUDITED}&src=extension`)).toBe(`${BASE}?src=extension`)
    expect(scrubAuditUrl(`${BASE}?src=extension&url=${AUDITED}`)).toBe(`${BASE}?src=extension`)
    expect(scrubAuditUrl(`${BASE}?ref=a&url=${AUDITED}&src=b`)).toBe(`${BASE}?ref=a&src=b`)
  })

  it('leaves no dangling separator, with or without a hash', () => {
    expect(scrubAuditUrl(`${BASE}?url=${AUDITED}`)).toBe(BASE)
    expect(scrubAuditUrl(`${BASE}?url=${AUDITED}#free-audit`)).toBe(`${BASE}#free-audit`)
  })

  it('handles an address that was not encoded', () => {
    expect(scrubAuditUrl(`${BASE}?url=https://secret.example/page`)).toBe(BASE)
  })

  it('does not touch lookalike parameters or ordinary text', () => {
    for (const s of ['https://optmizly.com/signup?redirect_url=%2Fpricing', 'Really? Yes & no', BASE]) {
      expect(scrubAuditUrl(s)).toBe(s)
    }
  })
})

describe('scrubDeep', () => {
  it('reaches nested values and leaves everything else alone', () => {
    const at = new Date(0)
    const url = `${BASE}?url=${AUDITED}`
    const out = scrubDeep({
      event: '$pageview', timestamp: at,
      properties: { $current_url: url, score: 61, list: [url, null] },
      $set_once: { $initial_current_url: url },
    })
    expect(JSON.stringify(out)).not.toContain('secret.example')
    expect(out.timestamp).toBe(at)
    expect(out.properties.score).toBe(61)
    expect(out.properties.list).toEqual([BASE, null])
  })
})
