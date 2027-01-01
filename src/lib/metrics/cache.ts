// Keeps provider answers for a few days, and makes simultaneous requests for the same thing
// share one paid call. SERVER ONLY.

import { Redis } from '@upstash/redis'
import { cacheDays } from './config'
import type { UnavailableReason } from './types'

/** What one provider call came back with. `no_data` is an answer we paid for, so it is kept. */
export type Answer<T> =
  | { ok: true; data: T; fetchedAt: string; costUsd: number }
  | { ok: false; reason: UnavailableReason; fetchedAt: string; costUsd: number }

export interface CacheStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown, opts: { ex: number }): Promise<unknown>
}

/** Used where there is no Redis: local development and scripts. */
export function memoryStore(now: () => number = Date.now): CacheStore {
  const entries = new Map<string, { value: unknown; until: number }>()
  return {
    async get(key) {
      const e = entries.get(key)
      return e && e.until > now() ? e.value : null
    },
    async set(key, value, { ex }) {
      entries.set(key, { value, until: now() + ex * 1000 })
    },
  }
}

const store: CacheStore =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : memoryStore()

const settled = (a: Answer<unknown>) => a.ok || a.reason === 'no_data'

export function createCache(redis: CacheStore = store, days: () => number = cacheDays) {
  const inFlight = new Map<string, Promise<Answer<unknown>>>()

  return async function cached<T>(key: string, load: () => Promise<Answer<T>>): Promise<Answer<T>> {
    const ttl = Math.round(days() * 86_400)
    const full = `metrics:v1:${key}`

    const running = inFlight.get(full) as Promise<Answer<T>> | undefined
    // The caller that started the call reports its cost, so a shared one is not counted twice.
    if (running) return { ...(await running), costUsd: 0 }

    const work = (async (): Promise<Answer<T>> => {
      if (ttl > 0) {
        // A cache that cannot be read costs a lookup, not the answer.
        const hit = (await redis.get(full).catch(() => null)) as Answer<T> | null
        if (hit) return { ...hit, costUsd: 0 }
      }
      const answer = await load()
      // Failures are not kept: the next request should find out whether they are over.
      if (ttl > 0 && settled(answer)) await redis.set(full, answer, { ex: ttl }).catch(() => {})
      return answer
    })()

    inFlight.set(full, work)
    try {
      return await work
    } finally {
      inFlight.delete(full)
    }
  }
}
