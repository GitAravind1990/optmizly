// The intent-100 study, resumable across days under a daily spend budget.
//
//   npx tsx@4 --env-file=.env --env-file=.env.local scripts/study-intent-100.ts [--budget 0.30]
//
// Phase 1 fills candidates.json: per seed, up to 20 keywords from DataForSEO keyword_suggestions,
// highest volume first, skipping close variants (same word set after normalising).
// Phase 2 walks each seed's candidates in volume order, fetches the US desktop results page, and
// keeps a keyword unless 7+ of its top-10 sites match an already-kept keyword's top 10: Google
// treating two searches as the same page is the dedupe test, not our word lists. A seed stops
// at 10 kept. Before every paid call the script reads today's account spend and stops once it
// reaches --budget, because the DataForSEO daily cap is shared with production.
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { getKeywordSuggestions, organicHost } from '../src/lib/dataforseo'

const DIR = 'docs/studies/intent-100'
const budgetArg = process.argv.indexOf('--budget')
const BUDGET = budgetArg > 0 ? Number(process.argv[budgetArg + 1]) : 0.3
const auth = 'Basic ' + Buffer.from(`${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`).toString('base64')

// Read once at start, then add each call's own reported cost. The account endpoint often
// answers without the money block when polled call by call (seen 2026-12-26), and unknown
// spend has to count as over budget, which stopped every run. Unknown at start still stops.
async function readSpend(): Promise<number> {
  for (let i = 0; i < 5; i++) {
    const j: any = await (await fetch('https://api.dataforseo.com/v3/appendix/user_data', { headers: { Authorization: auth } })).json().catch(() => null)
    const v = j?.tasks?.[0]?.result?.[0]?.money?.statistics?.day?.total
    if (typeof v === 'number') return v
    await new Promise(r => setTimeout(r, 5000))
  }
  return Infinity
}
let spent = Infinity
/** Each paid call's `cost`, as DataForSEO reports it in the response. */
const addCost = (c: unknown) => { spent += typeof c === 'number' ? c : 0.01 }
async function guard(): Promise<boolean> {
  if (spent === Infinity) spent = await readSpend()
  if (spent >= BUDGET) { console.log(`stop: spent $${spent.toFixed(3)} today, budget $${BUDGET}`); return false }
  return true
}

const STOP = new Set(['and', 'for', 'the', 'of', 'in', 'on', 'my', 'a', 'an', 'to', 's', 'with', 'is', 'are'])
const SYN: Record<string, string> = { optimization: 'optimize', optimisation: 'optimize', optimise: 'optimize', optimizing: 'optimize', agencies: 'agency', companies: 'company', checker: 'check', checking: 'check', vacancies: 'vacancy', strategies: 'strategy', services: 'service', tools: 'tool', tips: 'tip', backlink: 'backlinks' }
const norm = (k: string) => [...new Set(k.toLowerCase().replace(/e-e-a-t|e\.e\.a\.t/g, 'eeat').replace(/log in/g, 'login').replace(/[-_/]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w)).map(w => SYN[w] ?? w))].sort().join(' ')

;(async () => {
  const cf = `${DIR}/candidates.json`
  const cand = JSON.parse(readFileSync(cf, 'utf8'))
  const seen = new Set<string>([...cand.seeds.map(norm), ...cand.candidates.map((c: any) => norm(c.keyword))])

  // Phase 1: candidates for seeds not yet collected.
  for (const seed of cand.seeds) {
    if (cand.poolSizes[seed]) continue
    if (!(await guard())) return
    const s = await getKeywordSuggestions(seed, 'US', 100)
    addCost(0.03) // measured: ~$0.028 per call at 100 results; the helper does not return cost
    if (!s?.length) { console.log(`no suggestions for ${seed}; stopping rather than retrying`); return }
    const sorted = [...s].filter(k => k.volume > 0).sort((a, b) => b.volume - a.volume || a.keyword.length - b.keyword.length)
    cand.poolSizes[seed] = sorted.length
    let n = 0
    for (const k of sorted) {
      const kw = k.keyword.toLowerCase().trim()
      const key = norm(kw)
      if (seen.has(key)) continue
      seen.add(key)
      cand.candidates.push({ seed, keyword: kw, volume: k.volume })
      if (++n === 20) break
    }
    writeFileSync(cf, JSON.stringify(cand, null, 2))
    console.log(`candidates ${seed}: ${n}`)
  }

  // Phase 2: results pages, deduped by overlap.
  const sf = `${DIR}/serps.json`
  const st = existsSync(sf)
    ? JSON.parse(readFileSync(sf, 'utf8'))
    : { location: 'United States', language: 'en', device: 'desktop', overlapRule: 'dropped when 7+ of its top-10 sites match a kept keyword', fetched: {} as Record<string, any> }
  const kept = () => Object.values<any>(st.fetched).filter(f => f.kept && !f.failed)
  for (const seed of cand.seeds) {
    for (const c of cand.candidates.filter((x: any) => x.seed === seed)) {
      if (kept().filter(f => f.seed === seed).length >= 10) break
      const prev = st.fetched[c.keyword]
      if (prev && !(prev.failed && prev.attempts < 2)) continue
      if (!(await guard())) return
      const r = await fetch('https://api.dataforseo.com/v3/serp/google/organic/live/advanced', {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify([{ keyword: c.keyword, location_code: 2840, language_code: 'en', device: 'desktop', depth: 10, load_async_ai_overview: true }]),
      })
      const j: any = await r.json()
      addCost(j.cost)
      const res = j.tasks?.[0]?.result?.[0]
      if (j.tasks?.[0]?.status_code !== 20000 || !res) {
        // A vendor-side failure on one keyword: record it and move on; two strikes and it is left out.
        st.fetched[c.keyword] = { seed, keyword: c.keyword, failed: true, attempts: (prev?.attempts ?? 0) + 1, error: j.tasks?.[0]?.status_message ?? null }
        writeFileSync(sf, JSON.stringify(st, null, 2))
        console.log(`fail ${seed} | ${c.keyword}: ${j.tasks?.[0]?.status_message}`)
        continue
      }
      const organic = (res.items ?? []).filter((i: any) => i.type === 'organic').slice(0, 10)
        .map((i: any) => ({ pos: i.rank_group, site: organicHost(i) || null, title: i.title, breadcrumb: i.breadcrumb ?? null }))
      const sites = new Set<string>(organic.map((o: any) => o.site).filter(Boolean))
      const dup = kept().find(k => k.sites.filter((s: string) => sites.has(s)).length >= 7)
      st.fetched[c.keyword] = {
        seed, keyword: c.keyword, volume: c.volume, fetchedAt: new Date().toISOString(),
        features: (res.item_types ?? []).filter((t: string) => t !== 'organic'),
        organic, sites: [...sites], kept: !dup, duplicateOf: dup?.keyword ?? null,
      }
      writeFileSync(sf, JSON.stringify(st, null, 2))
      console.log(`${dup ? 'dup ' : 'KEEP'} ${seed} | ${c.keyword}${dup ? ' ~ ' + dup.keyword : ''}`)
    }
  }
  console.log(`done: ${kept().length} kept`)
})()
