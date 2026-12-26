// Writes docs/drafts/takeaways.json into BlogPost.takeaways for live posts.
//
//   node --env-file=.env scripts/apply-takeaways.mjs            dry run: shows what would change
//   node --env-file=.env scripts/apply-takeaways.mjs --apply    writes, with a backup per post
//
// Keeps each post's updatedAt as it was. The takeaways box is a summary of an unchanged
// article, and moving updatedAt would print "Last updated <today>" on every post and push a
// sitemap lastmod claiming 30 articles changed when none did, which is the freshness signal
// lib/blog.ts goes out of its way to keep honest. Prisma honours an explicitly set
// @updatedAt value, so passing the old one through preserves it.
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { PrismaClient } from '@prisma/client'

const apply = process.argv.includes('--apply')
const all = JSON.parse(readFileSync('docs/drafts/takeaways.json', 'utf8'))
const prisma = new PrismaClient()

const problems = []
for (const [slug, items] of Object.entries(all)) {
  if (!Array.isArray(items) || items.length < 3 || items.length > 4) problems.push(`${slug}: needs 3-4 takeaways, has ${items?.length}`)
  else if (items.some(t => typeof t !== 'string' || !t.trim() || t.length > 200)) problems.push(`${slug}: an item is empty, not text, or over 200 characters`)
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

let changed = 0
try {
  for (const [slug, takeaways] of Object.entries(all)) {
    const post = await prisma.blogPost.findUnique({ where: { slug } })
    if (!post) { console.log(`skip ${slug}: no such post`); continue }
    if (JSON.stringify(post.takeaways) === JSON.stringify(takeaways)) { console.log(`same ${slug}`); continue }
    changed++
    if (!apply) { console.log(`would set ${slug} (${takeaways.length} takeaways)`); continue }

    mkdirSync('.post-backups', { recursive: true })
    writeFileSync(`.post-backups/${slug}-${Date.now()}.json`, JSON.stringify(post))
    // Guarded on updatedAt so an edit made since this script read the row is never overwritten.
    const r = await prisma.blogPost.updateMany({
      where: { id: post.id, updatedAt: post.updatedAt },
      data: { takeaways, updatedAt: post.updatedAt },
    })
    console.log(r.count === 1 ? `set ${slug}` : `CONFLICT ${slug}: changed while running, not written`)
  }
} finally {
  await prisma.$disconnect()
}
console.log(apply ? `\n${changed} posts written.` : `\n${changed} posts would change. Nothing written. Add --apply to write.`)
