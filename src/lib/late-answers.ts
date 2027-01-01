// Waiting for AI answers that Google finished after our request had to end. Runs in the browser,
// because no single signed-in request can stay open long enough to do the waiting itself.

export type LateSurface = 'aiOverview' | 'aiMode'
export type LateTags = Partial<Record<LateSurface, string>>
export type LateItem = { tag: string; surface: LateSurface }

const SURFACES: LateSurface[] = ['aiOverview', 'aiMode']

/** The slowest answer measured took 76s, 31s past our limit, and a few more to be listed. */
const WAIT_MS = 40_000
const EVERY_MS = 5_000

type Ask<S> = (items: LateItem[]) => Promise<Record<string, S | null>>

export function askForLate<S>(url: string, about: { brand: string; domain?: string }): Ask<S> {
  return async items => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...about, items }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`Late answers: ${res.status}`)
    return (await res.json()).answers ?? {}
  }
}

/**
 * Fills in late answers, asking every few seconds until they are all in or the wait runs out.
 *
 * Never throws and never loses a result: whatever does not arrive stays null, which every
 * reader already treats as "not checked".
 */
export async function collectLate<S, T extends { aiOverview: S | null; aiMode: S | null; late?: LateTags }>(
  outcomes: T[],
  ask: Ask<S>,
  { waitMs = WAIT_MS, everyMs = EVERY_MS } = {}
): Promise<T[]> {
  const done = outcomes.map(o => ({ ...o }))
  let waiting = done.flatMap(o =>
    SURFACES.flatMap(surface => (o.late?.[surface] ? [{ o, surface, tag: o.late[surface] as string }] : [])))

  const deadline = Date.now() + waitMs
  while (waiting.length) {
    const answers = await ask(waiting.map(({ tag, surface }) => ({ tag, surface }))).catch(() => ({} as Record<string, S | null>))
    waiting = waiting.filter(w => {
      if (!(w.tag in answers)) return true
      w.o[w.surface] = answers[w.tag]
      return false
    })
    if (!waiting.length || Date.now() + everyMs > deadline) break
    await new Promise(r => setTimeout(r, everyMs))
  }
  for (const o of done) delete o.late
  return done
}
