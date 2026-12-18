import { describe, expect, it } from 'vitest'
import { extractFaqPairs } from '../faq-schema'

const answer = (body: string) => extractFaqPairs(`<h2>Why?</h2>${body}`)[0]?.answer
const sentence = (n: number) => `${'word '.repeat(n)}end.`

describe('FAQ answers', () => {
  it('keeps whole paragraphs and drops the one that does not fit', () => {
    expect(answer(`<p>Short one.</p><p>${sentence(120)}</p>`)).toBe('Short one.')
    expect(answer('<p>One.</p><p>Two.</p><p>Three.</p><p>Four.</p>')).toBe('One. Two. Three.')
  })

  it('cuts a long first paragraph after a sentence', () => {
    const a = answer(`<p>${sentence(40)} ${sentence(40)} ${sentence(40)}</p>`)
    expect(a.length).toBeLessThanOrEqual(500)
    expect(a.endsWith('end.')).toBe(true)
  })

  it('never cuts mid-word when there is no sentence end', () => {
    expect(answer(`<p>${'word '.repeat(200)}</p>`).endsWith('word')).toBe(true)
  })

  it('leaves no space before punctuation after a link', () => {
    expect(answer('<p>See <a href="/x">the score</a>, then stop.</p>')).toBe('See the score, then stop.')
  })
})
