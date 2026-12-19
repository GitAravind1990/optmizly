/**
 * Does the E-E-A-T checker give the same page the same score?
 *
 *   npx tsx --env-file=.env scripts/eeat-stability.ts <slug> [slug...]
 *
 * Reads live posts, changes nothing. Each post is run three times as it is and once with one
 * neutral sentence added. Run it after any change to the prompt or the checks, and compare with
 * the last output. It uses the same daily model allowance as production, so do a few at a time.
 */
import { EEAT_CHECKS, EEAT_SIGNALS, type EeatResult } from '../src/lib/eeat-rubric'
import { analyseEeat } from '../src/lib/eeat'
import { prisma } from '../src/lib/prisma'

const slugs = process.argv.slice(2)
if (!slugs.length) throw new Error('Name at least one post slug')

const points = (r: EeatResult) => EEAT_SIGNALS.flatMap(s => r.dimensions[s.key].checks.map(c => c.points))

async function main() {
  for (const slug of slugs) {
    const post = await prisma.blogPost.findUniqueOrThrow({ where: { slug } })
    const body = post.content.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ')
    const head = `${post.title}\n${post.description}\n${post.author}, ${post.authorTitle}\n${post.publishedAt?.toDateString()}\n\n`
    const runs: [string, EeatResult][] = []
    for (const label of ['run 1', 'run 2', 'run 3', '+ sentence']) {
      const text = label === '+ sentence' ? `${head}This page has several sections.\n${body}` : head + body
      const start = Date.now()
      runs.push([label, await analyseEeat(text)])
      console.log(slug, label, `${((Date.now() - start) / 1000).toFixed(1)}s`, points(runs.at(-1)![1]).join(''), 'overall', runs.at(-1)![1].overall)
    }
    const spread = Math.max(...runs.map(r => r[1].overall)) - Math.min(...runs.map(r => r[1].overall))
    const flips = EEAT_CHECKS.filter((_, i) => new Set(runs.map(r => points(r[1])[i])).size > 1).map(c => c.id)
    const worst = Math.max(...EEAT_SIGNALS.map((_, i) => {
      const sums = runs.map(r => points(r[1]).slice(i * 4, i * 4 + 4).reduce<number>((a, b) => a + b, 0))
      return Math.max(...sums) - Math.min(...sums)
    }))
    console.log(`${slug}: ${spread <= 5 && worst <= 1 ? 'PASS' : 'FAIL'} overall moved ${spread}, worst signal ${worst} of 8 points, changed: ${flips.join(', ') || 'none'}\n`)
  }
}

main().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => prisma.$disconnect())
