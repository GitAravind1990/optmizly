/**
 * Publish one drafted post, docs/drafts/<slug>.{html,json}: over its live row, or as a new post
 * when the JSON says "new": true.
 *
 *   node --env-file=.env scripts/publish-draft.mjs <slug>           shows what would change
 *   node --env-file=.env scripts/publish-draft.mjs <slug> --apply   changes the live post
 *
 * Use this for a rewrite, never scripts/seed-blog.ts: that one upserts every post it holds and
 * resets each publishedAt. The slug, author and publish date are never touched here.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'

const [slug, flag] = process.argv.slice(2)
if (!slug || !/^[a-z0-9-]+$/.test(slug)) throw new Error('Usage: publish-draft.mjs <slug> [--apply]')

const SITE = 'https://optmizly.com'
const draft = JSON.parse(readFileSync(`docs/drafts/${slug}.json`, 'utf8'))
const isNew = draft.new === true
const EDITABLE = ['title', 'description', 'tags', 'readingTime', ...(isNew ? ['category'] : [])]
// Optional: may be sent, never required. An array of 3-4 strings for the takeaways box.
const OPTIONAL = ['takeaways']
const raw = readFileSync(`docs/drafts/${slug}.html`, 'utf8')
const todos = raw.match(/<!--\s*TODO[\s\S]*?-->/g) ?? []
// Comments are notes to us, and would otherwise sit in the public page source.
const content = raw.replace(/<!--[\s\S]*?-->\n?/g, '').trim()

if (draft.slug !== slug) throw new Error(`Draft is for "${draft.slug}", not "${slug}"`)
const extra = Object.keys(draft.fields).filter(k => !EDITABLE.includes(k) && !OPTIONAL.includes(k))
if (extra.length) throw new Error(`Not editable here: ${extra.join(', ')}`)

if (isNew) {
  const missing = EDITABLE.filter(k => !draft.fields[k])
  if (missing.length) throw new Error(`A new post needs: ${missing.join(', ')}`)
}

const prisma = new PrismaClient()
try {
  const live = await prisma.blogPost.findUnique({ where: { slug } })
  if (!live && !isNew) throw new Error(`No live post "${slug}"`)
  if (live && isNew) throw new Error(`"${slug}" already exists, so this draft can't create it`)

  const problems = []
  // Someone edited the live post after this draft was written: publishing would undo that.
  if (live && live.updatedAt.toISOString() !== draft.basedOnUpdatedAt) {
    problems.push(`live post changed on ${live.updatedAt.toISOString()}, after this draft was started`)
  }
  for (const path of new Set([...content.matchAll(/href="(\/[^"#]*)/g)].map(m => m[1]))) {
    const { status } = await fetch(SITE + path, { redirect: 'manual' })
    if (status !== 200) problems.push(`${path} returns ${status} on the live site`)
  }

  for (const k of [...EDITABLE, ...OPTIONAL]) {
    const show = v => (Array.isArray(v) ? JSON.stringify(v) : v)
    if (draft.fields[k] !== undefined && show(draft.fields[k]) !== show(live?.[k])) console.log(`${k}:\n  - ${show(live?.[k]) ?? '(new)'}\n  + ${show(draft.fields[k])}`)
  }
  console.log(`content: ${live?.content.length ?? 0} -> ${content.length} characters`)
  todos.forEach(t => console.log('left out:', t.replace(/\s+/g, ' ')))
  problems.forEach(p => console.log('PROBLEM:', p))

  if (flag !== '--apply') console.log('\nNothing changed. Add --apply to publish.')
  else if (problems.length) throw new Error('Not published: fix the problems above first.')
  else if (isNew) {
    // Author and authorTitle come from the schema defaults.
    await prisma.blogPost.create({
      data: { slug, ...draft.fields, content, contentType: 'html', published: true, publishedAt: new Date() },
    })
    console.log(`\nPublished a new post: ${SITE}/blog/${slug}`)
  } else {
    mkdirSync('.post-backups', { recursive: true })
    const backup = `.post-backups/${slug}-${Date.now()}.json`
    writeFileSync(backup, JSON.stringify(live, null, 2))
    await prisma.blogPost.update({ where: { slug }, data: { ...draft.fields, content, contentType: 'html' } })
    console.log(`\nPublished. Previous version saved to ${backup}`)
  }
} finally {
  await prisma.$disconnect()
}
