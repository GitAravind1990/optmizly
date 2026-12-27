import { hasAdConsent } from '@/lib/analytics-consent'

/**
 * Remembers that a checkout was opened in this browser, so a sale can be reported to Google Ads
 * once the webhook has confirmed it.
 *
 * Coming back from Dodo proves nothing: a declined card returns to the same page. The sale is
 * the moment the account holds an ACTIVE subscription it did not hold before checkout.
 *
 * Browser-only, so a buyer who pays and never opens the dashboard here again is not counted.
 */
const KEY = 'gads_checkout'

/** Long enough to cover email verification and a slow redirect, short enough that an existing
 *  customer signing in on a new device is never counted as a new account. */
export const NEW_ACCOUNT_MS = 15 * 60 * 1000

const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

export type PendingCheckout = {
  at: number
  /** Our user id, so a second account in the same browser cannot be mistaken for the buyer. */
  userId: string
  /** The subscription held before checkout, if any. */
  priorSubscriptionId: string | null
  /** List price in USD. A coupon is applied at Dodo, so a discounted sale reads high. */
  value: number
}

export function rememberCheckout(c: Omit<PendingCheckout, 'at'>): void {
  if (!hasAdConsent()) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...c, at: Date.now() }))
  } catch {
    // Storage blocked. The checkout matters more than counting it.
  }
}

export function readPendingCheckout(now = Date.now()): PendingCheckout | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PendingCheckout | null
    if (!p) return null
    if (typeof p.at === 'number' && typeof p.userId === 'string' && now - p.at < MAX_AGE_MS) return p
    localStorage.removeItem(KEY)
  } catch {
    // Unreadable is the same as absent.
  }
  return null
}

export function clearPendingCheckout(): void {
  try { localStorage.removeItem(KEY) } catch { /* nothing stored */ }
}

export function isNewPaidSubscription(
  pending: PendingCheckout,
  sub: { userId?: string; dodoSubscriptionId?: string; status?: string } | null | undefined,
): boolean {
  return !!sub?.dodoSubscriptionId
    && sub.userId === pending.userId
    && sub.status === 'ACTIVE'
    && sub.dodoSubscriptionId !== pending.priorSubscriptionId
}

/** "$190" → 190. Zero when unreadable, which is sent as no value rather than a free sale. */
export function priceToNumber(price: string | undefined): number {
  const n = Number((price ?? '').replace(/[^0-9.]/g, ''))
  return Number.isFinite(n) ? n : 0
}
