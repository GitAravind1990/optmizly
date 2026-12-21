// Checks every pattern in the "Regex for Google Search Console" article (docs/drafts/
// regex-for-google-search-console.html) the way Search Console runs it: RE2 syntax, partial
// match, not case-sensitive (Google's help page, answer 17011165). Each pattern must compile
// under RE2, match every `yes` example and none of the `no` examples. With --corpus it also
// counts matches in the stored Search Console queries for optmizly.com.
//
//   node scripts/check-gsc-regex.mjs
//   node --env-file=.env scripts/check-gsc-regex.mjs --corpus
//
// Written with the Write tool on purpose: a shell heredoc turns \\b into a backspace.
import RE2 from 're2'

export const BRAND = 'optmizly|optimizly|optmizely'

export const PATTERNS = [
  { id: 'questions', dim: 'Query', pattern: '^(who|what|when|where|why|how|which|is|are|can|does|do|should)\\b',
    yes: ['what is a content score', 'how to check eeat', 'Is E-E-A-T a ranking factor'], no: ['content score what', 'whois lookup', 'showcase ideas'] },
  { id: 'branded', dim: 'Query', pattern: `(${BRAND})`,
    yes: ['optmizly', 'optimizly pricing', 'Optmizely login'], no: ['optimizely', 'content score'] },
  { id: 'non-branded', dim: 'Query', pattern: `(${BRAND})`, negate: true,
    yes: ['content score', 'optimizely'], no: ['optmizly pricing'] },
  { id: 'long-tail', dim: 'Query', pattern: '^(\\S+\\s+){4,}\\S+$',
    yes: ['how to check content score free', 'what is a good eeat score for seo'], no: ['content score checker', 'how to check content'] },
  { id: 'short', dim: 'Query', pattern: '^\\S+(\\s+\\S+)?$',
    yes: ['eeat', 'content score'], no: ['content score checker'] },
  { id: 'comparison', dim: 'Query', pattern: '\\b(vs|versus|alternatives?|compared?|comparison)\\b',
    yes: ['surfer vs clearscope', 'clearscope alternatives', 'compare seo tools'], no: ['canvas tips', 'vsco filters'] },
  { id: 'commercial', dim: 'Query', pattern: '\\b(best|top|reviews?)\\b',
    yes: ['best seo tools', 'top 10 keyword tools', 'surfer review'], no: ['stop words', 'bestow meaning'] },
  { id: 'price', dim: 'Query', pattern: '\\b(price|prices|pricing|cost|cheap|free|discount|coupon)\\b',
    yes: ['optmizly pricing', 'free eeat checker', 'surfer seo cost'], no: ['freedom', 'costume'] },
  { id: 'year', dim: 'Query', pattern: '\\b20[2-3][0-9]\\b',
    yes: ['seo trends 2026', 'best tools 2027'], no: ['2000 words article', 'error 2024x'] },
  { id: 'tool', dim: 'Query', pattern: '\\b(tool|tools|checker|generator|analy[sz]er|software)\\b',
    yes: ['eeat checker', 'content score tool', 'content analyser'], no: ['toolbar settings', 'check spelling'] },
  { id: 'variants', dim: 'Query', pattern: '\\be[-. ]?e[-. ]?a[-. ]?t\\b',
    yes: ['eeat', 'e-e-a-t score', 'e.e.a.t meaning', 'E E A T'], no: ['eat score', 'greeat'] },
  { id: 'exact', dim: 'Query', pattern: '^content score$',
    yes: ['content score', 'Content Score'], no: ['content score checker', 'what is a content score'] },
  { id: 'topic-group', dim: 'Query', pattern: '\\b(keywords?|serp|backlinks?|rank(ing|s)?)\\b',
    yes: ['keyword research for beginners', 'serp analysis', 'backlink audit', 'rank tracker'], no: ['franking machine', 'keywordless'] },
  { id: 'blog-pages', dim: 'Page', pattern: '^https://optmizly\\.com/blog/',
    yes: ['https://optmizly.com/blog/eeat-score'], no: ['https://optmizly.com/blog', 'https://optmizly.com/tools/eeat', 'https://optmizly.com/pricing?ref=blog/'] },
  { id: 'parameters', dim: 'Page', pattern: '\\?',
    yes: ['https://optmizly.com/pricing?ref=ph', 'https://optmizly.com/?utm_source=x'], no: ['https://optmizly.com/pricing'] },
]

const test = (p, s) => {
  const hit = new RE2(p.pattern, 'i').test(s)
  return p.negate ? !hit : hit
}

let failed = 0
for (const p of PATTERNS) {
  let re
  try { re = new RE2(p.pattern, 'i') } catch (e) { console.log(`FAIL ${p.id}: RE2 rejects it: ${e.message}`); failed++; continue }
  void re
  for (const s of p.yes) if (!test(p, s)) { console.log(`FAIL ${p.id}: should match "${s}"`); failed++ }
  for (const s of p.no) if (test(p, s)) { console.log(`FAIL ${p.id}: should not match "${s}"`); failed++ }
}
console.log(`${PATTERNS.length} patterns, ${failed} failures`)

if (process.argv.includes('--corpus')) {
  const { PrismaClient } = await import('@prisma/client')
  const prisma = new PrismaClient()
  const rows = await prisma.gscQueryRow.groupBy({
    by: ['query'],
    where: { siteUrl: { contains: 'optmizly.com' } },
    _sum: { impressions: true },
  })
  console.log(`corpus: ${rows.length} distinct queries for optmizly.com`)
  for (const p of PATTERNS.filter(p => p.dim === 'Query')) {
    const hits = rows.filter(r => test(p, r.query))
    const imp = hits.reduce((a, r) => a + (r._sum.impressions ?? 0), 0)
    console.log(`${p.id}: ${hits.length} queries, ${imp} impressions | e.g. ${hits.slice(0, 3).map(r => r.query).join(' ; ')}`)
  }
  await prisma.$disconnect()
}
process.exit(failed ? 1 : 0)
