import { describe, expect, it } from 'vitest'
import { AUTHORS, authorRef, getAuthorByName, personNode } from '../authors'
import { buildArticleJsonLd } from '../faq-schema'
import { APP_URL, buildPageGraph } from '../site-schema'

const article = (author: string) =>
  JSON.parse(buildArticleJsonLd({ slug: 's', title: 't', description: 'd', date: '2026-01-01', author }))

describe('article author', () => {
  it('points at the Person node on the author page', () => {
    const author = getAuthorByName('Aravindraj')!
    expect(article('Aravindraj').author['@id']).toBe(personNode(author)['@id'])
    expect(article('Aravindraj').author.url).toBe(`${APP_URL}/authors/aravindraj`)
  })

  it('names an unknown author without claiming a page for them', () => {
    expect(article('Someone Else').author).toEqual({ '@type': 'Person', name: 'Someone Else' })
  })
})

describe('author page graph', () => {
  it('is a ProfilePage about the person, with unique slugs behind it', () => {
    const a = AUTHORS[0]
    const graph = JSON.parse(buildPageGraph({
      path: '/authors/x', name: a.name, pageType: 'ProfilePage',
      mainEntity: { '@id': authorRef(a)['@id'] }, extra: [personNode(a)],
    }))['@graph']
    const page = graph.find((n: Record<string, unknown>) => n['@type'] === 'ProfilePage')
    expect(graph.some((n: Record<string, unknown>) => n['@id'] === page.mainEntity['@id'])).toBe(true)
    expect(new Set(AUTHORS.map(x => x.slug)).size).toBe(AUTHORS.length)
  })
})
