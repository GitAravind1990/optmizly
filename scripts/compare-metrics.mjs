/**
 * Dev only. What does each metrics provider say about a domain, and what did asking cost?
 *
 *   npm run metrics:compare -- ahrefs.com            every provider, side by side
 *   npm run metrics:compare -- ahrefs.com --location GB
 *   npm run metrics:benchmark                        the active providers on four known sites and
 *                                                    one that does not exist, checked against
 *                                                    DataForSEO's bulk endpoints
 *
 * Spends real money from the DataForSEO daily limit that production shares, so it reads today's
 * spend first (free) and stops if the run does not fit. Needs DATAFORSEO_* in .env.local.
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

process.loadEnvFile(fileURLToPath(new URL('../.env.local', import.meta.url)))
// Always ask the provider: this compares live answers, and must not write to the shared cache.
process.env.METRICS_CACHE_DAYS = '0'

const load = createRequire(import.meta.url)('jiti')(fileURLToPath(import.meta.url), {
  interopDefault: true,
  alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
})
const { metrics, metricText, PROVIDERS } = load('../src/lib/metrics/index.ts')
const { METRICS_CONFIG } = load('../src/lib/metrics/config.ts')
const { callDataForSEO } = load('../src/lib/dataforseo.ts')

const args = process.argv.slice(2)
const benchmark = args.includes('--benchmark')
const at = args.indexOf('--location')
const location = at >= 0 ? args[at + 1] : 'US'
const given = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1))
const MISSING = 'no-such-site-9xq7-optcheck.com'
const domains = given.length ? given : benchmark ? ['ahrefs.com', 'en.wikipedia.org', 'plausible.io', 'optmizly.com', MISSING] : []
if (!domains.length) { console.error('Usage: npm run metrics:compare -- <domain> [--location US]'); process.exit(1) }

const TOP = 3
const COST_PER_DOMAIN = 0.0121 + 0.0241 + 0.0124
const COST_OF_CHECK = 0.0126 + 3 * 0.0242
const need = domains.length * COST_PER_DOMAIN + (benchmark ? COST_OF_CHECK : 0)
const money = (await callDataForSEO('/v3/appendix/user_data')).result?.money
const cap = money?.limits?.day?.total
const spent = money?.statistics?.day?.total ?? 0
console.log(`DataForSEO today: $${spent.toFixed(3)} spent of ${cap ? `$${cap}` : 'no limit'}. This run needs about $${need.toFixed(2)}.`)
if (cap && spent + need > cap) {
  console.error('That does not fit under the daily limit, so nothing was run. The limit resets at 00:00 UTC.')
  process.exit(2)
}

const FIELDS = ['traffic', 'rankedKeywords', 'backlinks', 'referringDomains', 'domainRating']
const show = m => (m.value === null ? `not available (${m.reason})` : metricText(m))
const rows = (r, extra = () => ({})) => Object.fromEntries(FIELDS.map(f => {
  const m = r.metrics[f]
  return [f, { value: show(m), scope: m.scope ?? '-', estimated: m.estimated, asOf: m.asOf ?? '-', source: m.source, ...extra(f, m) }]
}))
const topKeywords = k => (k.keywords ?? []).map(x => `${x.keyword} (#${show(x.position)})`).join(', ') || `not available (${k.reason})`
let total = 0

if (!benchmark) {
  for (const domain of domains) for (const p of Object.values(PROVIDERS)) {
    const [d, k] = await Promise.all([p.getDomainMetrics(domain, { location }), p.getRankedKeywords(domain, { location, limit: TOP })])
    total += d.costUsd + k.costUsd
    console.log(`\n${domain} · ${p.id}${p.implemented ? '' : ' (NOT IMPLEMENTED)'} · cost $${(d.costUsd + k.costUsd).toFixed(4)}`)
    console.table(rows(d))
    console.log('top keywords:', topKeywords(k))
  }
} else {
  console.log('Active providers:', METRICS_CONFIG)
  const bulk = async (path, body = {}) => {
    const r = await callDataForSEO(path, { targets: domains, ...body })
    total += r.costUsd
    return new Map((r.ok ? r.result?.items ?? [] : []).map(i => [i.target, i]))
  }
  const [traffic, ranks, refs, links, ...results] = await Promise.all([
    bulk('/v3/dataforseo_labs/google/bulk_traffic_estimation/live', { location_code: 2840, language_code: 'en' }),
    bulk('/v3/backlinks/bulk_ranks/live', { rank_scale: 'one_hundred' }),
    bulk('/v3/backlinks/bulk_referring_domains/live'),
    bulk('/v3/backlinks/bulk_backlinks/live'),
    ...domains.map(async d => ({ d: await metrics.getDomainMetrics(d), k: await metrics.getRankedKeywords(d, { limit: TOP }) })),
  ])
  const flags = []
  for (const { d, k } of results) {
    total += d.costUsd + k.costUsd
    const organic = traffic.get(d.domain)?.metrics?.organic
    const check = {
      traffic: organic?.etv, rankedKeywords: organic?.count, backlinks: links.get(d.domain)?.backlinks,
      referringDomains: refs.get(d.domain)?.referring_domains, domainRating: ranks.get(d.domain)?.rank,
    }
    console.log(`\n${d.domain} · cost $${(d.costUsd + k.costUsd).toFixed(4)}`)
    console.table(rows(d, (f, m) => {
      const other = check[f]
      const note = m.value === null ? (other ? 'MISSING HERE' : 'ok')
        : d.domain === MISSING ? 'NUMBER FOR A SITE THAT DOES NOT EXIST'
        : typeof other !== 'number' ? 'unchecked'
        : Math.max(m.value, other) > 2 * Math.max(1, Math.min(m.value, other)) ? 'OFF BY MORE THAN 2x' : 'ok'
      if (!['ok', 'unchecked'].includes(note)) flags.push(`${d.domain} ${f}: ${show(m)} against ${other}: ${note}`)
      return { bulkEndpoint: typeof other === 'number' ? Math.round(other) : '-', check: note }
    }))
    console.log('top keywords:', topKeywords(k))
  }
  console.log(flags.length ? `\nFLAGGED\n${flags.join('\n')}` : '\nNothing flagged.')
}
console.log(`\nTotal cost $${total.toFixed(4)}`)
