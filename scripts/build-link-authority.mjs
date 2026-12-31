/**
 * Rebuilds src/lib/data/link-authority.json: the 100,000 best-connected domains in Common
 * Crawl's web graph, best first. The source is sorted, so only its first few MB are read.
 *
 *   node scripts/build-link-authority.mjs [release]     default: the newest release
 */
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { writeFileSync } from 'node:fs'

const LIMIT = 100_000
const release = process.argv[2]
  ?? (await (await fetch('https://index.commoncrawl.org/graphinfo.json')).json())[0].id
const url = `https://data.commoncrawl.org/projects/hyperlinkgraph/${release}/domain/${release}-domain-ranks.txt.gz`

const abort = new AbortController()
const res = await fetch(url, { signal: abort.signal })
if (!res.ok) throw new Error(`${url} answered ${res.status}`)
const body = Readable.fromWeb(res.body)
const gunzip = createGunzip()
body.on('error', () => {})   // aborting once we have enough is the normal ending
gunzip.on('error', () => {})
const domains = []
for await (const line of createInterface({ input: body.pipe(gunzip) })) {
  if (line.startsWith('#')) continue
  // harmonicc_pos  harmonicc_val  pr_pos  pr_val  host_rev  n_hosts
  const cols = line.split(/\s+/)
  if (Number(cols[0]) !== domains.length + 1) throw new Error(`unexpected order at: ${line}`)
  domains.push(cols[4].split('.').reverse().join('.'))
  if (domains.length === LIMIT) break
}
abort.abort()
if (domains.length !== LIMIT) throw new Error(`only ${domains.length} domains read`)

writeFileSync(new URL('../src/lib/data/link-authority.json', import.meta.url),
  JSON.stringify({ release, domains: domains.join(' ') }) + '\n')
console.log(release, domains.length, domains.slice(0, 12).join(' '))
process.exit(0)
