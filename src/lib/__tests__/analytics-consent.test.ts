import { afterEach, expect, it, vi } from 'vitest'
import { needsConsentAnswer } from '../analytics-consent'

afterEach(() => vi.unstubAllGlobals())

it('asks again only when an earlier yes covered less than the banner does now', () => {
  const asks = (storage: Record<string, string>) => {
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => storage[k] ?? null } })
    return needsConsentAnswer()
  }
  expect(asks({})).toBe(true)
  expect(asks({ cookie_consent: 'accepted', cookie_consent_ads: 'accepted' })).toBe(true)
  expect(asks({ cookie_consent: 'accepted', cookie_consent_remarketing: 'accepted' })).toBe(true)
  expect(asks({ cookie_consent: 'accepted', cookie_consent_meta: 'accepted' })).toBe(false)
  expect(asks({ cookie_consent: 'declined' })).toBe(false)
})
