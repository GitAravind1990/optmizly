// An answer that arrives after we stopped waiting is collected, and one that never does stays
// "not checked". Timings are from the 2027-01-01 scan that lost five finished answers.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { lateOutcomes, readLateItems, runPrompt } from '@/lib/ai-visibility'
import { collectLate, type LateItem } from '@/lib/late-answers'

const timeout = () => { throw Object.assign(new Error('slow'), { name: 'TimeoutError' }) }
const answer = (text: string, domain = 'rival.com') => ({ tasks: [{ status_code: 20000, result: [{ items: [
  { type: 'ai_overview', markdown: text, references: [{ domain, url: `https://${domain}/p`, title: 't' }] }] }] }] })

let calls: Array<{ url: string; body: Record<string, unknown> }> = []
let reply: (url: string) => unknown
beforeEach(() => {
  calls = []
  vi.stubEnv('DATAFORSEO_LOGIN', 'l'); vi.stubEnv('DATAFORSEO_PASSWORD', 'p')
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body)[0] : {} })
    return Response.json(reply(url))
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it('marks a timed-out lookup as late, by the tag it was sent with', async () => {
  reply = url => (url.includes('ai_mode') ? timeout() : answer('Acme is good'))
  const o = await runPrompt('what is acme', 'Acme', 'acme.com')
  expect(o.aiOverview?.mentions).toBe(1)
  expect(o.aiMode).toBeNull()
  expect(o.late).toEqual({ aiMode: calls.find(c => c.url.includes('ai_mode'))!.body.tag })
})

it('does not wait for a lookup that failed outright', async () => {
  reply = () => ({ tasks: [{ status_code: 50000 }] })
  expect(await runPrompt('q', 'Acme', 'acme.com')).toEqual({ prompt: 'q', aiOverview: null, aiMode: null })
})

it('fetches what is finished, skips what is not, and gives up on what failed', async () => {
  reply = url => url.includes('id_list')
    ? { tasks: [{ result: [
        { id: '1', status: 20000, metadata: { tag: 'done' } },
        { id: '2', status: 40602, metadata: { tag: 'running' } },
        { id: '3', status: 50000, metadata: { tag: 'broken' } },
        { id: '4', status: 20000, metadata: { tag: 'overview' } },
        { id: '5', status: 20000, metadata: {} }] }] }
    : url.endsWith('/3') ? { tasks: [{ status_code: 50000 }] } : answer('Acme, says Acme', 'acme.com')
  const items = ['done', 'running', 'broken', 'unlisted'].map((tag): LateItem => ({ tag, surface: 'aiMode' }))
  const r = await lateOutcomes([...items, { tag: 'overview', surface: 'aiOverview' }], 'Acme', 'acme.com')
  expect(Object.keys(r).sort()).toEqual(['broken', 'done', 'overview'])
  expect(r.done).toMatchObject({ answerPresent: true, mentions: 2, cited: true })
  expect(r.broken).toBeNull()
  expect(calls.map(c => c.url).filter(u => /task_get/.test(u)).map(u => u.split('/google/')[1]).sort())
    .toEqual(['ai_mode/task_get/advanced/1', 'ai_mode/task_get/advanced/3', 'organic/task_get/advanced/4'])
  // The vendor refuses a window that ends now or later.
  const to = String(calls[0].body.datetime_to).replace(' +00:00', 'Z').replace(' ', 'T')
  expect(new Date(to).getTime()).toBeLessThan(Date.now())
})

it('leaves an answer for next time when listing or fetching it fails', async () => {
  const item: LateItem = { tag: 'a', surface: 'aiMode' }
  reply = timeout
  expect(await lateOutcomes([item], 'Acme', null)).toEqual({})
  reply = url => (url.includes('id_list') ? { tasks: [{ result: [{ id: '1', status: 20000, metadata: { tag: 'a' } }] }] } : timeout())
  expect(await lateOutcomes([item], 'Acme', null)).toEqual({})
})

it('only accepts real tags, up to the limit', () => {
  const ok = { tag: crypto.randomUUID(), surface: 'aiMode' }
  expect(readLateItems([ok, { tag: 'x', surface: 'aiMode' }, { ...ok, surface: 'other' }, null, ok, ok], 2)).toEqual([ok, ok])
  expect(readLateItems('nope', 2)).toEqual([])
})

const quick = { waitMs: 60, everyMs: 5 }

it('keeps asking until every answer is in, and asks only for what is missing', async () => {
  const ask = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ a: 1 })
    .mockResolvedValueOnce({ b: null })
  const given = [{ aiOverview: 9, aiMode: null, late: { aiMode: 'a' } }, { aiOverview: null, aiMode: 8, late: { aiOverview: 'b' } }, { aiOverview: 7, aiMode: 7 }]
  expect(await collectLate<number, (typeof given)[number]>(given, ask, quick))
    .toEqual([{ aiOverview: 9, aiMode: 1 }, { aiOverview: null, aiMode: 8 }, { aiOverview: 7, aiMode: 7 }])
  expect(ask.mock.calls.map(c => c[0].length)).toEqual([2, 2, 1])
})

it('gives up in time and keeps everything it already had', async () => {
  const ask = vi.fn().mockResolvedValue({})
  expect(await collectLate([{ aiOverview: 9, aiMode: null, late: { aiMode: 'a' } }], ask, quick)).toEqual([{ aiOverview: 9, aiMode: null }])
  expect(ask.mock.calls.length).toBeGreaterThan(1)
  ask.mockClear()
  await collectLate([{ aiOverview: 9, aiMode: null }], ask, quick)
  expect(ask).not.toHaveBeenCalled()
})
