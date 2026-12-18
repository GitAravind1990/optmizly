import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { AUTHORS, authorPath, authorRef, getAuthorBySlug, personNode } from '@/lib/authors'
import { getAllPosts } from '@/lib/blog'
import { buildPageGraph } from '@/lib/site-schema'

export function generateStaticParams() {
  return AUTHORS.map(a => ({ slug: a.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const author = getAuthorBySlug((await params).slug)
  if (!author) return {}
  return {
    title: `${author.name}, ${author.title}`,
    description: author.summary,
    alternates: { canonical: authorPath(author) },
    openGraph: {
      title: `${author.name}, ${author.title}`,
      description: author.summary,
      url: authorPath(author),
      type: 'profile',
    },
  }
}

export default async function AuthorPage({ params }: { params: Promise<{ slug: string }> }) {
  const author = getAuthorBySlug((await params).slug)
  if (!author) notFound()
  const posts = (await getAllPosts()).filter(p => p.author === author.name)

  const schema = buildPageGraph({
    path: authorPath(author),
    name: author.name,
    datePublished: '2026-12-18',
    pageType: 'ProfilePage',
    mainEntity: { '@id': authorRef(author)['@id'] },
    breadcrumb: [{ name: 'Blog', path: '/blog' }, { name: author.name, path: authorPath(author) }],
    extra: [personNode(author)],
  })

  return (
    <div className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: schema }} />
      <PageHeader />

      <main className="mx-auto max-w-2xl px-6 py-16">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-slate-400">
          <Link href="/" className="hover:text-slate-600">Home</Link>
          <span aria-hidden="true"> › </span>
          <Link href="/blog" className="hover:text-slate-600">Blog</Link>
          <span aria-hidden="true"> › </span>
          <span className="text-slate-600">{author.name}</span>
        </nav>

        <div className="flex items-center gap-4 mb-8">
          {author.photo ? (
            <img src={author.photo} alt={author.name} width={72} height={72} className="h-[72px] w-[72px] shrink-0 rounded-full object-cover" />
          ) : (
            <div aria-hidden="true" className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full bg-brand-600 text-2xl font-bold text-white">
              {author.name[0]}
            </div>
          )}
          <div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900">{author.name}</h1>
            <p className="mt-1 text-sm text-slate-500">{author.title}</p>
          </div>
        </div>

        {author.bio.map(p => (
          <p key={p} className="mb-4 leading-relaxed text-slate-600">{p}</p>
        ))}

        <div className="mt-6 flex flex-wrap gap-5 text-sm font-medium">
          {author.profiles.map(p => (
            <a key={p.url} href={p.url} target="_blank" rel="me noopener noreferrer" className="text-blue-600 hover:underline">
              {p.label}
            </a>
          ))}
          <Link href="/about" className="text-blue-600 hover:underline">About Optmizly</Link>
          <Link href="/contact" className="text-blue-600 hover:underline">Contact</Link>
        </div>

        {posts.length > 0 && (
          <section className="mt-14">
            <h2 className="mb-4 text-lg font-bold text-slate-900">Articles by {author.name}</h2>
            <ul className="divide-y divide-slate-100 border-y border-slate-100">
              {posts.map(p => (
                <li key={p.slug} className="py-4">
                  <Link href={`/blog/${p.slug}`} className="font-semibold text-slate-900 hover:text-blue-700">
                    {p.title}
                  </Link>
                  <p className="mt-1 text-xs text-slate-500">{p.category} · {p.readingTime}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  )
}
