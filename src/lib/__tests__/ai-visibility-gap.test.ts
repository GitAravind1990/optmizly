import { expect, it } from 'vitest'
import { gapRemainder, gapReport, gapSentence, rankLabel } from '@/lib/ai-visibility-gap'
import type { PromptOutcome, SurfaceOutcome } from '@/lib/ai-visibility'

const a = (citedDomains: string[] = [], mentions = 0, cited = false): SurfaceOutcome => ({ answerPresent: true, mentions, cited, citedDomains })
const none: SurfaceOutcome = { answerPresent: false, mentions: 0, cited: false, citedDomains: [] }
const q = (prompt: string, aiOverview: SurfaceOutcome | null, aiMode: SurfaceOutcome | null): PromptOutcome => ({ prompt, aiOverview, aiMode })

const run = [
  q('won', a(['me.com', 'rival.com'], 9, true), a(['rival.com'])),
  q('named only', a(['rival.com'], 1), none),
  q('lost twice', a(['www.Rival.com', 'other.com']), a(['rival.com'])),
  q('lost once', a(['rival.com']), null),
  q('platforms only', a(['en.wikipedia.org', 'm.youtube.com', 'google.com', 'help.me.com']), none),
  q('nothing', none, none),
  q('failed', null, none),
]
const g = gapReport(run, 'https://www.me.com/')

it('counts queries, not mentions, and every query lands somewhere', () => {
  expect(g).toMatchObject({ total: 7, named: 2, cited: 1, losing: 2, absent: 1, noAnswer: 1, unchecked: 1 })
})

it('counts a competitor once per losing query, whatever the surface or spelling', () => {
  expect(g.competitors).toEqual([{ domain: 'rival.com', won: 2 }, { domain: 'other.com', won: 1 }])
})

it('never lists a platform, Google, or the site itself as a competitor', () => {
  const p = g.queries.find(x => x.query === 'platforms only')!
  expect(p.losing).toBe(false)
  expect(p.surfaces[0].citedInstead).toEqual([])
  expect(g.hasUnknownSources).toBe(true)
})

it('names nobody "instead" where the site was cited, and puts losses first', () => {
  const won = g.queries.find(x => x.query === 'won')!
  expect(won.surfaces.map(s => s.citedInstead)).toEqual([[], ['rival.com']])
  expect(g.queries.slice(0, 2).map(x => x.query)).toEqual(['lost twice', 'lost once'])
})

it('keeps a failed lookup apart from an answer without the brand', () => {
  expect(g.queries.find(x => x.query === 'lost once')!.surfaces.map(s => s.state)).toEqual(['answered', 'unchecked'])
})

it('writes the headline, and only claims a ranking when there was one', () => {
  expect(gapSentence(g, 'ranked-keywords')).toBe('Google’s AI answers name you in 2 of the 7 queries you rank for, and cite you in 1. The other 2 are going to competitors.')
  expect(gapSentence(g, 'keywords', 'Acme')).toBe('Google’s AI answers name Acme in 2 of the 7 queries checked, and cite it in 1. The other 2 are going to competitors.')
  expect(gapSentence({ ...g, losing: 0 }, 'search-console')).toContain('None are going to competitors.')
  expect(gapSentence({ ...g, named: 0, cited: 0, losing: 1 }, 'keywords')).toContain('in 0. Competitors are winning 1 of them.')
  expect(gapRemainder(g)).toBe('1 query had no AI answer, 1 query was answered without citing a competitor we could identify, 1 query could not be checked.')
})

it('shows only the rank that is known', () => {
  expect(rankLabel('a', 'ranked-keywords', {})).toBe('Top 10')
  expect(rankLabel('a', 'search-console', { a: 7.25 })).toBe('7.3')
  expect(rankLabel('b', 'search-console', { a: 7 })).toBe('—')
  expect(rankLabel('a', 'keywords', { a: 7 })).toBe('—')
})
