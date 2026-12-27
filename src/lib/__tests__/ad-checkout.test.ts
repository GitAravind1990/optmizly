import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isNewPaidSubscription, priceToNumber, readPendingCheckout, rememberCheckout, type PendingCheckout,
} from '../ad-checkout'

const pending = (over: Partial<PendingCheckout> = {}): PendingCheckout =>
  ({ at: 0, userId: 'u1', priorSubscriptionId: null, value: 19, ...over })
const sub = { userId: 'u1', dodoSubscriptionId: 'sub_new', status: 'ACTIVE' }

describe('isNewPaidSubscription', () => {
  it('counts a first subscription, and an upgrade to a different one', () => {
    expect(isNewPaidSubscription(pending(), sub)).toBe(true)
    expect(isNewPaidSubscription(pending({ priorSubscriptionId: 'sub_old' }), sub)).toBe(true)
  })

  it('does not count a visit that bought nothing', () => {
    expect(isNewPaidSubscription(pending(), null)).toBe(false)
    expect(isNewPaidSubscription(pending({ priorSubscriptionId: 'sub_new' }), sub)).toBe(false)
  })

  it('does not count a declined card, a trial, or another account in this browser', () => {
    for (const status of ['PAST_DUE', 'TRIALING', 'CANCELLED']) {
      expect(isNewPaidSubscription(pending(), { ...sub, status })).toBe(false)
    }
    expect(isNewPaidSubscription(pending({ userId: 'someone-else' }), sub)).toBe(false)
  })
})

describe('pending checkout', () => {
  let store: Record<string, string>
  beforeEach(() => {
    store = {}
    const localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v },
      removeItem: (k: string) => { delete store[k] },
    }
    vi.stubGlobal('localStorage', localStorage)
    vi.stubGlobal('window', { localStorage })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stores nothing without ad consent', () => {
    rememberCheckout({ userId: 'u1', priorSubscriptionId: null, value: 19 })
    expect(store).toEqual({})
  })

  it('is read back for three days, then forgotten', () => {
    store = { cookie_consent: 'accepted', cookie_consent_ads: 'accepted' }
    rememberCheckout({ userId: 'u1', priorSubscriptionId: null, value: 19 })
    expect(readPendingCheckout()).toMatchObject({ userId: 'u1', value: 19 })
    expect(readPendingCheckout(Date.now() + 4 * 24 * 3600 * 1000)).toBeNull()
    expect(store.gads_checkout).toBeUndefined()
  })

  it('survives junk in storage', () => {
    store.gads_checkout = '{oops'
    expect(readPendingCheckout()).toBeNull()
  })
})

it('reads a card price', () => {
  expect(priceToNumber('$190')).toBe(190)
  expect(priceToNumber('$1,290')).toBe(1290)
  expect(priceToNumber(undefined)).toBe(0)
})
