import { APP_URL, ORG_ID } from '@/lib/site-schema'

/**
 * The people who write on the blog, keyed by the name stored in `BlogPost.author`.
 *
 * In code rather than a table: there is one author, and a byline that resolves to nothing
 * should fail in review, not in production.
 *
 * Every line here is a claim about a real person. Add only what they have supplied — an
 * invented credential on the page that exists to prove credentials is the worst place for one.
 */
export interface Author {
  slug: string
  /** Must match `BlogPost.author` exactly. */
  name: string
  title: string
  /** One sentence for the meta description and the Person schema. */
  summary: string
  /** Paragraphs shown on the author page. */
  bio: string[]
  /** Path under /public. Omit and the initial is shown instead. */
  photo?: string
  /** The person's own profiles, not the company's: this is what `sameAs` asserts. */
  profiles: Array<{ label: string; url: string }>
}

export const AUTHORS: Author[] = [
  {
    slug: 'aravindraj',
    name: 'Aravindraj',
    title: 'Founder, Optmizly',
    summary: 'Aravindraj is the founder of Optmizly and builds the platform alone, from design and code to support.',
    bio: [
      'I build Optmizly on my own: the design, the code and the support. I also write the guides on this blog.',
      'I started it because answering one question, why a site was not showing up, took a keyword tool, a crawler, a rank tracker, a schema validator and two spreadsheets. None of them could tell me whether an AI assistant could read the page at all.',
      // TODO(EEAT): real SEO experience, supplied by Aravindraj — years, roles, sites worked on.
    ],
    // TODO(EEAT): photo, e.g. '/authors/aravindraj.jpg'
    // TODO(EEAT): personal LinkedIn URL. Not linkedin.com/company/optmizly, which is the company.
    profiles: [],
  },
]

export const getAuthorBySlug = (slug: string): Author | undefined => AUTHORS.find(a => a.slug === slug)
export const getAuthorByName = (name: string): Author | undefined => AUTHORS.find(a => a.name === name)

export const authorPath = (author: Author): string => `/authors/${author.slug}`

/** The short form an article's `author` field points at. The `@id` is what ties it to the
 *  full Person node on the author page. */
export function authorRef(author: Author) {
  const url = `${APP_URL}${authorPath(author)}`
  return { '@type': 'Person', '@id': `${url}#person`, name: author.name, url }
}

export function personNode(author: Author): Record<string, unknown> {
  return {
    ...authorRef(author),
    jobTitle: author.title,
    description: author.summary,
    worksFor: { '@id': ORG_ID },
    ...(author.photo ? { image: `${APP_URL}${author.photo}` } : {}),
    ...(author.profiles.length ? { sameAs: author.profiles.map(p => p.url) } : {}),
  }
}
