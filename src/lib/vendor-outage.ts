// Notices when a vendor has stopped answering, so visitors are told at once instead of each
// waiting out a timeout to learn the same thing.
//
// On 2026-12-31 DataForSEO's live Google endpoints hung for well over half an hour. Every visitor
// to the free AI visibility checker waited 45 seconds, was told to try again, and waited again.
//
// SERVER ONLY.

import { Redis } from '@upstash/redis'

/** Failures in a row, across all visitors, before we call it an outage. Three is one full check. */
export const OUTAGE_AFTER_FAILURES = 3

/** While it lasts, one request per this many seconds goes through to see if it is over. */
export const OUTAGE_RETRY_SECONDS = 180

/** With no traffic to say otherwise, an outage is forgotten after this long. */
const FORGET_SECONDS = 30 * 60

export interface OutageStore {
  get(key: string): Promise<unknown>
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<unknown>
  set(key: string, value: string, opts: { ex: number; nx: true } | { ex: number; nx?: undefined }): Promise<unknown>
  del(...keys: string[]): Promise<unknown>
}

let store: OutageStore | null = null

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  store = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  })
}

/**
 * Every method fails open: if Redis is unreachable the checker behaves as it did before this
 * existed, because a broken outage detector must not be able to cause an outage.
 */
export function outageMonitor(vendor: string, redis: OutageStore | null = store) {
  const failures = `outage:${vendor}:failures`
  const waiting = `outage:${vendor}:waiting`

  return {
    /** Whether to turn this request away. Lets one through per retry window, as the test. */
    async isDown(): Promise<boolean> {
      if (!redis) return false
      try {
        if (Number(await redis.get(failures) ?? 0) < OUTAGE_AFTER_FAILURES) return false
        // NX makes exactly one caller the tester when the window lapses, not everyone at once.
        return (await redis.set(waiting, '1', { ex: OUTAGE_RETRY_SECONDS, nx: true })) === null
      } catch {
        return false
      }
    },

    /** Records a request the vendor did not answer. True when that makes it an outage. */
    async failed(): Promise<boolean> {
      if (!redis) return false
      try {
        const count = await redis.incr(failures)
        await redis.expire(failures, FORGET_SECONDS)
        if (count < OUTAGE_AFTER_FAILURES) return false
        await redis.set(waiting, '1', { ex: OUTAGE_RETRY_SECONDS })
        return true
      } catch {
        return false
      }
    },

    /** Any answer at all ends it. */
    async answered(): Promise<void> {
      try {
        await redis?.del(failures, waiting)
      } catch {
        // The next answer clears it, or it expires.
      }
    },
  }
}
