import { describe, expect, it } from 'vitest'
import { cleanCheckoutReturn } from '../checkout-return'

const SETTINGS = 'https://optmizly.com/dashboard/settings'

describe('cleanCheckoutReturn', () => {
  it('drops everything Dodo adds, so no page URL carries an email', () => {
    expect(cleanCheckoutReturn(`${SETTINGS}?subscription_id=sub_1&status=active&email=a%40b.com`)).toBe(SETTINGS)
    expect(cleanCheckoutReturn(`${SETTINGS}?payment_id=pay_1&status=failed&email=a%40b.com&license_key=K`)).toBe(SETTINGS)
  })

  it('keeps the parameters the page itself uses', () => {
    expect(cleanCheckoutReturn(`${SETTINGS}?tab=billing&email=a%40b.com`)).toBe(`${SETTINGS}?tab=billing`)
  })

  it('does nothing when there is nothing to drop, or the redirect would loop', () => {
    expect(cleanCheckoutReturn(SETTINGS)).toBeNull()
    expect(cleanCheckoutReturn(`${SETTINGS}?tab=integrations&connected=1`)).toBeNull()
    expect(cleanCheckoutReturn('https://optmizly.com/login?status=active')).toBeNull()
  })
})
