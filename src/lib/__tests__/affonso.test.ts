import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAffonsoReferral, sanitizeAffonsoReferral } from '../affonso'

const create = vi.fn()
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'clerk_1' }),
  currentUser: async () => ({ emailAddresses: [{ emailAddress: 'buyer@example.com' }], fullName: 'Buyer' }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: async () => ({ id: 'user_1', plan: 'FREE' }) },
    subscription: { findUnique: async () => null },
  },
}))
vi.mock('@/lib/posthog-server', () => ({ captureServerEvent: async () => {}, captureServerException: async () => {} }))
vi.mock('@/lib/dodopayments', () => ({
  dodo: { checkoutSessions: { create: (body: unknown) => create(body) } },
  isCouponEligibleProduct: () => true,
}))
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { constructor(public status: number, m: string) { super(m) } } }))

beforeEach(() => { create.mockReset().mockResolvedValue({ checkout_url: 'https://checkout.example/x' }) })
afterEach(() => vi.unstubAllGlobals())

async function checkout(extra: object) {
  const { POST } = await import('@/app/api/checkout/route')
  const res = await POST(new Request('http://localhost/api/checkout', {
    method: 'POST', body: JSON.stringify({ productId: 'pdt_1', ...extra }),
  }) as never)
  return { status: res.status, metadata: create.mock.calls[0]?.[0].metadata }
}

describe('checkout metadata', () => {
  it('carries the referral under the key Affonso reads, beside our own fields', async () => {
    expect(await checkout({ ref: 'partner', affonsoReferral: 'cmdhq6ayf0001' })).toEqual({
      status: 200,
      metadata: { userId: 'user_1', clerkId: 'clerk_1', ref: 'partner', affonso_referral: 'cmdhq6ayf0001' },
    })
  })

  it.each([undefined, null, '', 42, {}, 'has spaces', 'x'.repeat(101)])('omits %j and still opens checkout', async bad => {
    expect(await checkout({ affonsoReferral: bad })).toEqual({
      status: 200, metadata: { userId: 'user_1', clerkId: 'clerk_1' },
    })
  })
})

describe('reading the referral in the browser', () => {
  const visit = (affonso_referral: unknown, cookie: string) => {
    vi.stubGlobal('window', { affonso_referral })
    vi.stubGlobal('document', { cookie })
  }

  it('prefers the pixel, then the cookie, then nothing', () => {
    visit('fromPixel', 'affonso_referral=fromCookie')
    expect(readAffonsoReferral()).toBe('fromPixel')
    visit(undefined, 'a=1; affonso_referral=fromCookie')
    expect(readAffonsoReferral()).toBe('fromCookie')
    visit('', 'a=1; affonso_referral_x=no')
    expect(readAffonsoReferral()).toBeNull()
  })

  it('never throws, because a purchase depends on it', () => {
    visit('', 'affonso_referral=%E0%A4%A')
    expect(readAffonsoReferral()).toBeNull()
    vi.stubGlobal('window', undefined)
    expect(readAffonsoReferral()).toBeNull()
    expect(sanitizeAffonsoReferral('<script>')).toBeNull()
  })
})
