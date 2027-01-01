const DFS_BASE = 'https://api.dataforseo.com'

export function isDataForSEOConfigured(): boolean {
  return !!process.env.DATAFORSEO_LOGIN && !!process.env.DATAFORSEO_PASSWORD
}

/** Unwraps one Promise.allSettled result, treating a rejection the same as the
 *  DataForSEO functions' own null-on-failure contract — a rejected lookup and a
 *  `null` return both mean "couldn't check this one," so callers handle both alike. */
export function settledOrNull<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === 'fulfilled' ? result.value : null
}

function getAuth(): string {
  const login = process.env.DATAFORSEO_LOGIN
  const password = process.env.DATAFORSEO_PASSWORD
  if (!login || !password) {
    throw new Error('DataForSEO credentials not configured (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD)')
  }
  return 'Basic ' + Buffer.from(`${login}:${password}`).toString('base64')
}

/**
 * How long to wait for DataForSEO before calling a lookup failed.
 *
 * Without a limit, a hung call outlives the route: Vercel kills the function at maxDuration,
 * the catch never runs, and the customer stays charged for nothing. Added after 2026-12-31,
 * when the live SERP endpoints stopped answering for hours. So every route's lookups, added
 * up, have to end inside its maxDuration with room left to refund.
 *
 * Generous on purpose: a limit that cuts off a slow but working lookup is its own outage.
 */
const DFS_TIMEOUT_MS = 30_000
/** 100 results deep, so slower. Its callers do little after it. */
const DFS_RANK_TIMEOUT_MS = 40_000
/** Google writes these answers while we wait. Nothing follows them in either route. */
const DFS_AI_TIMEOUT_MS = 45_000
/** Runs before the rank checks in the same request. */
const DFS_BUSINESS_TIMEOUT_MS = 20_000

async function dfsPost<T>(path: string, body: unknown, timeoutMs = DFS_TIMEOUT_MS, onTimeout?: () => void): Promise<T | null> {
  try {
    const res = await fetch(`${DFS_BASE}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: getAuth(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch (e) {
    if ((e as Error)?.name === 'TimeoutError') onTimeout?.()
    return null
  }
}

async function dfsGet<T>(path: string, timeoutMs = DFS_TIMEOUT_MS): Promise<T | null> {
  try {
    const res = await fetch(`${DFS_BASE}${path}`, {
      headers: { Authorization: getAuth() },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

// ─── For the metrics layer (src/lib/metrics) ──────────────────────────────────

export type DfsFailure = 'not_configured' | 'daily_cap' | 'rate_limited' | 'timeout' | 'provider_error'

export type DfsAnswer<T> =
  /** `result` is null when the call worked and DataForSEO had nothing to return. */
  | { ok: true; result: T | null; costUsd: number }
  | { ok: false; reason: DfsFailure; detail: string; costUsd: number }

/** DataForSEO answers HTTP 200 and puts the real outcome in a status code of its own. */
function dfsFailure(code: number | undefined): DfsFailure {
  if (code === 40203) return 'daily_cap'
  if (code === 40202 || code === 40209) return 'rate_limited'
  return 'provider_error'
}

/**
 * One task, with why it failed and what it cost. dfsPost above says only "null", which cannot
 * tell a site with no data from a spent budget. Without a body it is a GET.
 */
export async function callDataForSEO<T>(path: string, task?: object): Promise<DfsAnswer<T>> {
  const fail = (reason: DfsFailure, detail: string, costUsd = 0): DfsAnswer<T> => {
    console.error(`[dataforseo] ${path}: ${reason} (${detail})`)
    return { ok: false, reason, detail, costUsd }
  }
  if (!isDataForSEOConfigured()) return fail('not_configured', 'no credentials')
  try {
    const res = await fetch(`${DFS_BASE}${path}`, {
      method: task ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: getAuth() },
      body: task ? JSON.stringify([task]) : undefined,
      signal: AbortSignal.timeout(DFS_TIMEOUT_MS),
    })
    const json = (await res.json().catch(() => null)) as {
      status_code?: number
      status_message?: string
      tasks?: Array<{ status_code?: number; status_message?: string; cost?: number; result?: T[] | null }>
    } | null
    const t = json?.tasks?.[0]
    const code = t?.status_code ?? json?.status_code
    if (res.status === 429) return fail('rate_limited', 'HTTP 429')
    // 40501 and the like arrive as task errors too, so only 20000 counts as an answer.
    if (!res.ok || !t || code !== 20000) {
      return fail(dfsFailure(code), `HTTP ${res.status}, ${code}: ${t?.status_message ?? json?.status_message ?? 'no body'}`, t?.cost)
    }
    return { ok: true, result: t.result?.[0] ?? null, costUsd: t.cost ?? 0 }
  } catch (e) {
    const timedOut = (e as Error)?.name === 'TimeoutError'
    return fail(timedOut ? 'timeout' : 'provider_error', (e as Error)?.message ?? 'unknown')
  }
}

/** US in English by default. Null for a country we have no code for, rather than US numbers. */
export function organicMarket(location = 'US', language?: string): { location_code: number; language_code: string } | null {
  const code = ORGANIC_LOCATION_CODES[location.toUpperCase()]
  return code ? { location_code: code, language_code: language ?? ORGANIC_LANGUAGE_CODES[location.toUpperCase()] } : null
}

// ─── Organic rank (rank tracker) ──────────────────────────────────────────────

// Google Ads geotargeting criteria IDs, which DataForSEO's location_code reuses.
// Must match the country options offered in the Rank Tracker project form.
const ORGANIC_LOCATION_CODES: Record<string, number> = {
  US: 2840, GB: 2826, AU: 2036, CA: 2124, IN: 2356,
  DE: 2276, FR: 2250, SG: 2702, NZ: 2554,
}

const ORGANIC_LANGUAGE_CODES: Record<string, string> = {
  US: 'en', GB: 'en', AU: 'en', CA: 'en', IN: 'en',
  DE: 'de', FR: 'fr', SG: 'en', NZ: 'en',
}

type OrganicRankResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      item_types?: string[]
      items: OrganicItem[]
    }>
  }>
}

type OrganicItem = {
  type: string
  rank_absolute: number
  domain: string
  url: string
  breadcrumb?: string | null
  website_name?: string | null
}

export type OrganicRankResult = {
  found: boolean
  rank: number | null
  url: string | null
}

function normalizeHost(u: string): string {
  return u.replace(/^https?:\/\//, '').replace(/^www\./, '').toLowerCase().split('/')[0]
}

/**
 * The site an organic result really belongs to, or '' if the response does not say.
 *
 * Google now wraps organic results in `google.com/goto` redirects too, as it did AI Overview
 * sources from October, and DataForSEO then reports every result's `domain` as `google.com`.
 * Measured 2026-12-23: 66 of 72 top-6 results across 12 queries, and 10 of 10 on "content
 * score". Matched on that field, Rank Tracker read every customer as "not ranking" and the
 * competitor lists were ten copies of google.com.
 *
 * The `breadcrumb` Google displays still begins with the real origin
 * ("https://docs.surferseo.com › Surfer › Tool Guide"), so it costs no request to read. Only
 * the path after it is truncated. `website_name` is the fallback, used when it is a domain
 * ("surferseo.com") and not a brand ("Yoast"). Unwrapped results keep their `domain`, so
 * Google's own pages (search.google.com, developers.google.com) still read as Google.
 */
export function organicHost(item: Pick<OrganicItem, 'domain' | 'url' | 'breadcrumb' | 'website_name'>): string {
  if (!isGoogleGoto(item.url ?? '')) return typeof item.domain === 'string' ? normalizeHost(item.domain) : ''
  const origin = (item.breadcrumb ?? '').split('›')[0].trim()
  if (/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(origin)) return normalizeHost(origin)
  const name = (item.website_name ?? '').trim()
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(name)) return normalizeHost(name)
  return ''
}

/** The page an organic result links to: resolved when Google wrapped it, null if it could
 *  not be. Never the wrapper, which would send a crawl or a customer to google.com.
 *
 *  Best effort. Google answers a few of these per IP and then serves a "Verifying your
 *  request" page: measured 2026-12-23, 2 of 10 resolved in parallel and 6 of 10 paced 1.5s
 *  apart. So never make a rank or a domain depend on this. Both come from organicHost(). */
async function organicUrl(item: OrganicItem): Promise<string | null> {
  if (!isGoogleGoto(item.url ?? '')) return item.url ?? null
  return resolveGoogleGoto(item.url).catch(() => null)
}

// DataForSEO's task-level code for "the query ran fine, there's just nothing to
// return" (e.g. a keyword with zero organic/local-pack results) — a real, confirmed
// empty result, not a failed call. Distinct from 20000 (success with data) and from
// genuine errors (auth, quota, malformed request, etc).
const DFS_NO_RESULTS = 40102

/**
 * Real Google organic rank for `domain` on `keyword` (top 100 results). Returns null
 * (not `{found:false}`) when the lookup itself couldn't be completed — missing
 * credentials, network failure, non-200 HTTP, or a task-level DataForSEO error — so
 * callers can tell "couldn't check this time" apart from "confirmed not ranking" and
 * avoid recording a false rank-lost alert over a transient API hiccup.
 */
export async function getOrganicRank(
  keyword: string,
  domain: string,
  targetLocation: string,
  deviceType: string
): Promise<OrganicRankResult | null> {
  const data = await dfsPost<OrganicRankResponse>('/v3/serp/google/organic/live/advanced', [
    {
      keyword,
      location_code: ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US,
      language_code: ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en',
      device: deviceType === 'mobile' ? 'mobile' : 'desktop',
      depth: 100,
    },
  ], DFS_RANK_TIMEOUT_MS)

  const task = data?.tasks?.[0]
  if (!task) return null
  if (task.status_code === DFS_NO_RESULTS) return { found: false, rank: null, url: null }
  if (task.status_code !== 20000) return null

  const targetHost = normalizeHost(domain)
  const items = task.result?.[0]?.items ?? []
  const match = items.find(i => {
    if (i.type !== 'organic' || typeof i.rank_absolute !== 'number') return false
    const host = organicHost(i)
    return !!host && (host === targetHost || host.endsWith(`.${targetHost}`))
  })

  if (!match) return { found: false, rank: null, url: null }
  // The rank is known from the breadcrumb alone; the page is one extra request to Google,
  // and stays null rather than a google.com wrapper if Google will not say.
  return { found: true, rank: match.rank_absolute, url: await organicUrl(match) }
}

/** `url` is '' when Google wrapped the result and would not say where it leads, or when the
 *  caller asked for domains only. Filter it out before crawling. */
export type SerpResult = { domain: string; url: string; rank: number }

const SERP_FEATURE_LABELS: Record<string, string> = {
  ai_overview: 'AI Overview',
  featured_snippet: 'Featured Snippet',
  people_also_ask: 'People Also Ask',
  video: 'Video',
  images: 'Images',
  related_searches: 'Related Searches',
  top_stories: 'Top Stories',
  local_pack: 'Local Pack',
  shopping: 'Shopping',
  knowledge_graph: 'Knowledge Graph',
  reviews: 'Reviews',
}

/** Real top organic Google results for a keyword, plus which real SERP features
 *  (AI Overview, People Also Ask, etc.) are actually present — no target domain
 *  filter, unlike getOrganicRank above. Same endpoint, same 20000/40102 status
 *  handling; extracts more of the response than getOrganicRank does (that function
 *  only needs one domain match, this needs the full ranked list and the response's
 *  own item_types field). Used to ground Ranking Engine's "top competitors" and
 *  "SERP features" in the keyword's actual current SERP instead of AI-invented data. */
export async function getTopSerpResults(
  keyword: string,
  targetLocation: string,
  deviceType: string,
  limit = 10,
  // Resolving costs a request to Google per result; callers that only want domains skip it.
  { resolveUrls = true }: { resolveUrls?: boolean } = {}
): Promise<{ items: SerpResult[]; features: string[] } | null> {
  const data = await dfsPost<OrganicRankResponse>('/v3/serp/google/organic/live/advanced', [
    {
      keyword,
      location_code: ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US,
      language_code: ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en',
      device: deviceType === 'mobile' ? 'mobile' : 'desktop',
      depth: limit,
    },
  ])

  const task = data?.tasks?.[0]
  if (!task) return null
  if (task.status_code === DFS_NO_RESULTS) return { items: [], features: [] }
  if (task.status_code !== 20000) return null

  const result = task.result?.[0]
  const items = result?.items ?? []
  // A result whose site cannot be named is dropped, not reported as google.com.
  const organic = items
    .filter(i => i.type === 'organic' && typeof i.rank_absolute === 'number')
    .sort((a, b) => a.rank_absolute - b.rank_absolute)
    .slice(0, limit)
    .map(i => ({ item: i, domain: organicHost(i) }))
    .filter(x => x.domain)
  const topItems = await Promise.all(organic.map(async ({ item, domain }) => ({
    domain,
    url: resolveUrls ? (await organicUrl(item)) ?? '' : isGoogleGoto(item.url ?? '') ? '' : item.url,
    rank: item.rank_absolute,
  })))

  const features = (result?.item_types ?? [])
    .filter(t => t !== 'organic')
    .map(t => SERP_FEATURE_LABELS[t] ?? t)

  return { items: topItems, features }
}

/** One AI answer for one prompt: the text an engine produced, and who it cited. */
export type AiAnswer = {
  surface: 'ai_overview' | 'ai_mode'
  /** Present at all. A prompt that triggers no AI answer is a real, reportable result. */
  present: boolean
  /** The fullest text form the response offers, used for mention detection. */
  text: string
  /** Distinct domains cited in the answer, in the order the engine listed them. */
  citedDomains: string[]
  /** Every cited URL, so a page-level report is possible later without re-fetching. */
  citedUrls: Array<{ domain: string; url: string; title: string }>
  /**
   * Publisher names of sources whose page could not be identified, such as "Ahrefs" when
   * Google's redirect would not resolve. Used only to decide whether the brand was cited;
   * never stored, because a name is not a page.
   */
  unresolvedSources?: string[]
}

type AiOverviewRef = { domain?: string; url?: string; title?: string; source?: string }
type AiOverviewItem = { type?: string; text?: string; markdown?: string; references?: AiOverviewRef[] }
type AiOverviewElement = {
  type?: string
  markdown?: string
  items?: AiOverviewItem[]
  references?: AiOverviewRef[]
}
type AiSerpResponse = {
  tasks?: Array<{
    status_code?: number
    result?: Array<{ items?: AiOverviewElement[] }>
  }>
}

/**
 * Pulls the AI answer for one prompt off a SERP response.
 *
 * Both surfaces return the same element shape — `ai_mode` responses carry items typed
 * `ai_overview` too — so one extractor serves both. Measured against a live response: the
 * element has a 3k-character `markdown`, five nested `ai_overview_element` items with their own
 * `text` and `references`, and a top-level `references` array of
 * `{ source, domain, url, title, text }`.
 *
 * `markdown` is preferred for mention detection because it is the only field containing the
 * whole answer; concatenating the nested `text` fields lost half of it (1,463 chars against
 * 3,085) in the measured case.
 */
function extractAiAnswer(data: AiSerpResponse | null, surface: AiAnswer['surface']): AiAnswer | null {
  const task = data?.tasks?.[0]
  if (!task) return null
  const empty: AiAnswer = { surface, present: false, text: '', citedDomains: [], citedUrls: [] }
  if (task.status_code === DFS_NO_RESULTS) return empty
  if (task.status_code !== 20000) return null

  const el = (task.result?.[0]?.items ?? []).find(i => i.type === 'ai_overview')
  if (!el) return empty

  const text = el.markdown?.trim()
    || (el.items ?? []).map(i => i.markdown ?? i.text ?? '').join('\n\n').trim()
  if (!text) return empty

  // Top-level references first, then any only present on a nested item, de-duplicated by URL.
  const seen = new Set<string>()
  const citedUrls: AiAnswer['citedUrls'] = []
  const sources = new Map<string, string>()
  for (const r of [...(el.references ?? []), ...(el.items ?? []).flatMap(i => i.references ?? [])]) {
    if (typeof r.url !== 'string' || !r.url || seen.has(r.url)) continue
    seen.add(r.url)
    if (typeof r.source === 'string' && r.source.trim()) sources.set(r.url, r.source.trim().slice(0, 100))
    citedUrls.push({
      domain: normalizeHost(typeof r.domain === 'string' ? r.domain : ''),
      url: r.url,
      title: typeof r.title === 'string' ? r.title.slice(0, 300) : '',
    })
  }

  return {
    surface,
    present: true,
    text,
    citedDomains: [...new Set(citedUrls.map(u => u.domain).filter(Boolean))],
    citedUrls,
    ...(sources.size ? { sourceByUrl: sources } : {}),
  } as AiAnswer
}

const GOOGLE_HOSTS = new Set(['google.com', 'www.google.com'])
const isGoogleGoto = (u: string) => {
  try {
    const x = new URL(u)
    return x.protocol === 'https:' && GOOGLE_HOSTS.has(x.hostname) && x.pathname === '/goto'
  } catch {
    return false
  }
}

/**
 * Where one `google.com/goto?url=...` link really points, or null if we could not tell.
 *
 * Follows Location headers only, and only while they stay on google.com: the first hop that
 * leaves Google is the answer, and it is never fetched. So the only server this ever contacts
 * is Google, whatever the response contains.
 */
async function resolveGoogleGoto(url: string): Promise<string | null> {
  let cur = url
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(cur, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OptmizlyBot/1.0)' },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null)
    const loc = res?.headers.get('location')
    if (!loc) return null
    const next = new URL(loc, cur)
    if (!GOOGLE_HOSTS.has(next.hostname)) return next.href
    cur = next.href
  }
  return null
}

/**
 * Replaces Google's redirect wrappers with the pages they point to.
 *
 * Since some time between 2026-09-24 and 2026-10-22 Google wraps every AI Overview source in a
 * `google.com/goto` redirect, and DataForSEO reports the reference's domain as `google.com`.
 * Measured 2026-12-21: 37 of 37 and 19 of 19 references wrapped, two prompts. Taken at face
 * value, every source was google.com, so a customer's own site could never read as cited.
 * The stored runs show it: September's list real domains, October's already include google.com.
 *
 * Each link resolves in two hops (301 to www.google.com, 302 to the page), ~1-2s, all in
 * parallel, when Google answers with a redirect. It does not always: past a handful of quick
 * requests it serves a "Verifying your request" page instead (seen 2026-12-21, 5 of 7 links),
 * and we do not try to get past that. Datacenter IPs will likely see it more often.
 *
 * So an unresolved link falls back to DataForSEO's `source`, the publisher name. Often that is
 * a domain itself ("Frase.io", "seocrawl.ai") and is used as one. Otherwise ("Ahrefs") the
 * link gets no domain, since reporting google.com would be a false citation, and the name is
 * handed to summarise() as an unresolved source to compare with the brand.
 */
async function unwrapGoogleRedirects(answer: AiAnswer | null): Promise<AiAnswer | null> {
  if (!answer) return null
  const { sourceByUrl, ...rest } = answer as AiAnswer & { sourceByUrl?: Map<string, string> }
  answer = rest
  if (!answer.present || !answer.citedUrls.some(u => isGoogleGoto(u.url))) return answer
  const unresolved: string[] = []
  const citedUrls = await Promise.all(answer.citedUrls.map(async u => {
    if (!isGoogleGoto(u.url)) return u
    const real = await resolveGoogleGoto(u.url).catch(() => null)
    if (real) return { ...u, url: real, domain: normalizeHost(real) }
    const source = sourceByUrl?.get(u.url) ?? ''
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(source)) return { ...u, domain: normalizeHost(source) }
    if (source) unresolved.push(source)
    return { ...u, domain: '' }
  }))
  // Two wrappers can point at the same page; keep the first, as the extractor does.
  const seen = new Set<string>()
  const unique = citedUrls.filter(u => !seen.has(u.url) && !!seen.add(u.url))
  return {
    ...answer,
    citedUrls: unique,
    citedDomains: [...new Set(unique.map(u => u.domain).filter(Boolean))],
    ...(unresolved.length ? { unresolvedSources: [...new Set(unresolved)] } : {}),
  }
}

/**
 * The AI Overview shown on a normal Google SERP for this prompt.
 *
 * `load_async_ai_overview` is required: without it the element arrives as a stub with
 * `asynchronous_ai_overview: true` and no text, which would read as "no AI answer" when there
 * is one. Measured cost $0.0035 per call.
 *
 * Returns null only when the call itself failed, which callers must keep distinct from
 * `present: false` — "we could not look" and "Google showed no AI answer" are different
 * findings and only one of them is about the customer's page.
 */
export async function getAiOverviewAnswer(
  prompt: string,
  targetLocation = 'US',
  ticket?: LookupTicket
): Promise<AiAnswer | null> {
  const data = await dfsPost<AiSerpResponse>('/v3/serp/google/organic/live/advanced', [
    {
      keyword: prompt,
      location_code: ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US,
      language_code: ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en',
      device: 'desktop',
      depth: 10,
      load_async_ai_overview: true,
      ...(ticket && { tag: ticket.tag }),
    },
  ], DFS_AI_TIMEOUT_MS, () => { if (ticket) ticket.late = true })
  return unwrapGoogleRedirects(extractAiAnswer(data, 'ai_overview'))
}

/**
 * Google AI Mode's answer for this prompt. Separate endpoint, same element shape.
 * Measured cost $0.004 per call.
 */
export async function getAiModeAnswer(
  prompt: string,
  targetLocation = 'US',
  ticket?: LookupTicket
): Promise<AiAnswer | null> {
  const data = await dfsPost<AiSerpResponse>('/v3/serp/google/ai_mode/live/advanced', [
    {
      keyword: prompt,
      location_code: ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US,
      language_code: ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en',
      ...(ticket && { tag: ticket.tag }),
    },
  ], DFS_AI_TIMEOUT_MS, () => { if (ticket) ticket.late = true })
  return unwrapGoogleRedirects(extractAiAnswer(data, 'ai_mode'))
}

/** Names one lookup so its answer can be collected if we stop waiting before it is ready. */
export type LookupTicket = { tag: string; late: boolean }

/** A scan takes minutes, and its first batch may hold a late answer. */
const LATE_WINDOW_MS = 20 * 60 * 1000
const DFS_IN_PROGRESS = new Set([20100, 40601, 40602])

/**
 * Collects answers that finished after we hung up.
 *
 * DataForSEO completes and bills a live lookup whether or not we are still connected, and keeps
 * the result. Measured 2027-01-01: four AI Mode questions took 59-76s against our 45s limit, and
 * all four were still there an hour later. Listing and fetching them costs nothing.
 *
 * A tag missing from the result is not ready yet. Null means the lookup ended without a usable
 * answer, so there is nothing to keep waiting for.
 */
export async function getLateAiAnswers(
  wanted: Array<{ tag: string; surface: AiAnswer['surface'] }>
): Promise<Map<string, AiAnswer | null>> {
  const found = new Map<string, AiAnswer | null>()
  if (!wanted.length) return found
  const at = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} +00:00`
  const list = await dfsPost<{
    tasks?: Array<{ result?: Array<{ id: string; status?: number; metadata?: { tag?: string } }> | null }>
  }>('/v3/serp/id_list', [{
    datetime_from: at(Date.now() - LATE_WINDOW_MS),
    // A window ending now or later is refused outright (40501).
    datetime_to: at(Date.now() - 1000),
    limit: 1000,
    sort: 'desc',
    include_metadata: true,
  }], 15_000)
  const byTag = new Map((list?.tasks?.[0]?.result ?? []).map(r => [r.metadata?.tag, r]))

  await Promise.all(wanted.map(async ({ tag, surface }) => {
    const row = byTag.get(tag)
    if (!row || DFS_IN_PROGRESS.has(row.status ?? 0)) return
    const engine = surface === 'ai_mode' ? 'ai_mode' : 'organic'
    const data = await dfsGet<AiSerpResponse>(`/v3/serp/google/${engine}/task_get/advanced/${row.id}`, 20_000)
    // Our fetch failing says nothing about the answer, so leave it to be asked for again.
    if (data) found.set(tag, await unwrapGoogleRedirects(extractAiAnswer(data, surface)))
  }))
  return found
}

/* Removed: getAllInTitleCount, and with it the KGR-style "Opportunity Ratio".
 *
 * It divided a title-match count by search volume, taking the numerator from this
 * endpoint's se_results_count. Live probing showed that field cannot support the
 * metric: it is a Google estimate that does not respect the search operator, and the
 * numbers are internally contradictory in a way that reproduces exactly across runs.
 *
 *   "seo checker"                          plain 130  intitle: 9,170  allintitle:   101
 *   "wordpress speed optimization plugin"              intitle:   196  allintitle: 5,740
 *   "best crm for small business"                      intitle: 1,660  allintitle: 6,850
 *
 * allintitle: matches are a strict subset of intitle: matches, which are a strict
 * subset of the unrestricted search, so every row above is impossible. Sampling the
 * returned titles confirmed Google silently drops the operator on many queries while
 * still reporting a large count — so neither operator gives a usable numerator.
 *
 * Ranking "magic" keywords now uses keyword_difficulty from getKeywordMetrics, a
 * calibrated DataForSEO Labs metric, rather than a scraped estimate. */

// ─── Local rank (geogrid) ─────────────────────────────────────────────────────

type MapsResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items: Array<{
        type: string
        rank_group: number
        title: string
        place_id?: string
      }>
    }>
  }>
}

export interface LocalPackRankResult {
  /** true if the business appeared in the local pack, false if confirmed absent. */
  found: boolean
  rank: number | null
}

// Generic filler words that shouldn't be required for a title match — real Google
// Business Profile titles routinely append marketing taglines/qualifiers ("Best IVF
// Centre in Coimbatore", "- Best in Maternity") that break contiguous substring
// matching even when the actual business name is fully present, just not adjacent.
const TITLE_MATCH_STOPWORDS = new Set(['the', 'and', 'of', 'in', 'at', 'for', 'a', 'an'])

/** True if every significant word of `businessName` appears somewhere in `title`
 *  (order/adjacency don't matter) — e.g. "Iswarya Fertility Centre" matches "Iswarya
 *  IVF & Fertility Centre Coimbatore" even though "IVF &" breaks contiguity. */
function titleMatchesBusinessName(title: string, businessName: string): boolean {
  const titleLower = title.toLowerCase()
  const words = businessName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length > 2 && !TITLE_MATCH_STOPWORDS.has(w))
  if (words.length === 0) return titleLower.includes(businessName.toLowerCase())
  return words.every(w => titleLower.includes(w))
}

/**
 * `placeId`, when known, matches the exact listing — chain/franchise locations often
 * share one generic display title (e.g. every "Starbucks" shows as "Starbucks Coffee
 * Company" regardless of which specific store), so title-substring matching alone
 * silently misses them. Falls back to title matching when no placeId is available.
 */
async function fetchLocalPackRank(
  keyword: string,
  coords: { lat: number; lng: number },
  businessName: string,
  placeId?: string
): Promise<LocalPackRankResult | null> {
  const data = await dfsPost<MapsResponse>('/v3/serp/google/maps/live/advanced', [
    {
      keyword,
      language_code: 'en',
      location_coordinate: `${coords.lat},${coords.lng},9km`,
      se_domain: 'google.com',
      depth: 20,
    },
  ])

  const task = data?.tasks?.[0]
  if (!task) return null
  if (task.status_code === DFS_NO_RESULTS) return { found: false, rank: null }
  const items = task.result?.[0]?.items
  if (task.status_code !== 20000 || !items) return null

  // DataForSEO's local-pack item type is "maps_search", not "maps".
  const match = items.find(item => {
    if (item.type !== 'maps_search') return false
    return placeId ? item.place_id === placeId : titleMatchesBusinessName(item.title, businessName)
  })
  if (!match) return { found: false, rank: null }
  return { found: true, rank: match.rank_group }
}

// Null means the lookup failed, which is never the same as `found: false`. Geogrid draws the
// two differently, and Multi-Location SEO's rank checker auto-creates "investigate ranking
// drop" tasks and alerts — needs to tell a real drop apart from a failed API call.
export async function getLocalPackRank(
  keyword: string,
  coords: { lat: number; lng: number },
  businessName: string,
  placeId?: string
): Promise<LocalPackRankResult | null> {
  return fetchLocalPackRank(keyword, coords, businessName, placeId)
}

type MyBusinessInfoResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items: Array<{
        type: string
        title: string
        latitude: number
        longitude: number
        place_id: string
        rating?: { value?: number; votes_count?: number }
      }>
    }>
  }>
}

export interface BusinessCoordinates {
  lat: number
  lng: number
  placeId: string
  /** Real Google Business Profile rating/review count, when Google reports them. */
  rating: number | null
  reviewCount: number | null
}

/**
 * Resolves a business's real Google Business Profile data (coordinates, rating, review
 * count) by name + city/state, for cases where only a street address is on file (no
 * stored lat/lng) — used both for local-pack rank checks and to seed a new location
 * with real starting stats instead of fabricated ones. US-only for now, matching the
 * Multi-Location SEO's location schema (no country field).
 */
// DataForSEO's location_name matches Google Ads' geo-target names exactly, which
// spell out the full state name ("Washington") — a two-letter abbreviation ("WA",
// what nearly every US address actually uses) is rejected outright as an invalid
// field, not just a no-match. Multi-Location SEO's State field is free text with
// no format hint, so real users overwhelmingly type the abbreviation.
const US_STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
  MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  DC: 'District of Columbia',
}

function normalizeStateName(state: string): string {
  const full = US_STATE_NAMES[state.trim().toUpperCase()]
  return full ?? state.trim()
}

/**
 * "We looked and it is not there" and "we could not look" are different answers.
 *
 * This used to return null for both, and the one caller that surfaces the result told the
 * user to "verify the business name and city match its Google Business Profile" either way.
 * That is correct advice for a genuine miss and actively misleading for an auth failure, a
 * rate limit or a network blip - it sends someone to correct data that was never wrong.
 *
 * DFS_NO_RESULTS (40102) is a real "no results" answer, not an error, so it belongs with the
 * genuine miss. Anything else non-20000, and any absent response at all, is upstream.
 */
export type BusinessLookup =
  | { ok: true; coords: BusinessCoordinates }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'upstream'; detail: string }

export async function resolveBusinessCoordinates(
  businessName: string,
  city: string,
  state: string
): Promise<BusinessLookup> {
  const data = await dfsPost<MyBusinessInfoResponse>('/v3/business_data/google/my_business_info/live', [
    {
      keyword: businessName,
      location_name: `${city},${normalizeStateName(state)},United States`,
      language_code: 'en',
    },
  ], DFS_BUSINESS_TIMEOUT_MS)

  // dfsPost swallows network and non-2xx responses into null, so no response is upstream.
  const task = data?.tasks?.[0]
  if (!task) {
    console.error(`[resolveBusinessCoordinates] no task in response for "${businessName}" in ${city}, ${state}`)
    return { ok: false, reason: 'upstream', detail: 'no response from the business lookup' }
  }

  if (task.status_code === DFS_NO_RESULTS) return { ok: false, reason: 'not_found' }

  if (task.status_code !== 20000) {
    const detail = `status_code=${task.status_code}`
    console.error(`[resolveBusinessCoordinates] lookup failed for "${businessName}" in ${city}, ${state}: ${detail}`)
    return { ok: false, reason: 'upstream', detail }
  }

  // A successful call with nothing in it is a genuine miss, as is a hit with no coordinates
  // to place it - neither is something the user can fix by retrying.
  const item = task.result?.[0]?.items?.[0]
  if (!item) return { ok: false, reason: 'not_found' }
  if (typeof item.latitude !== 'number' || typeof item.longitude !== 'number') {
    return { ok: false, reason: 'not_found' }
  }

  return {
    ok: true,
    coords: {
      lat: item.latitude,
      lng: item.longitude,
      placeId: item.place_id,
      rating: typeof item.rating?.value === 'number' ? item.rating.value : null,
      reviewCount: typeof item.rating?.votes_count === 'number' ? item.rating.votes_count : null,
    },
  }
}

/**
 * For callers that only want the coordinates and treat every failure the same way - account
 * creation enriches a location with its rating and never blocks on the lookup.
 */
export async function resolveBusinessCoordinatesOrNull(
  businessName: string,
  city: string,
  state: string
): Promise<BusinessCoordinates | null> {
  const r = await resolveBusinessCoordinates(businessName, city, state)
  return r.ok ? r.coords : null
}

// ─── Backlinks summary ─────────────────────────────────────────────────────────

type BacklinksSummaryResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      backlinks?: number
      referring_domains?: number
      referring_ips?: number
      backlinks_spam_score?: number
      broken_backlinks?: number
      rank?: number
      referring_links_attributes?: { nofollow?: number }
    }> | null
  }>
}

type BulkRanksResponse = {
  tasks?: Array<{
    status_code?: number
    result?: Array<{ items?: Array<{ target?: string; rank?: number }> }>
  }>
}

export interface BacklinksSummary {
  totalBacklinks: number
  referringDomains: number
  referringIPs: number
  spamScore: number
  brokenBacklinks: number
  dofollowLinks: number
  nofollowLinks: number
  /**
   * DataForSEO's backlink rank, 0-1000 — the domain authority signal.
   *
   * Arrived in every response from the day this function was written and was dropped on the
   * floor until 2026-09-23, while six tools called OpenPageRank for the same concept. Three of
   * them were already making this exact call in the same handler. See `domain-authority.ts`
   * for why a 0 here means "unknown" rather than "measured zero".
   */
  rank: number
}

/** Real backlink profile summary for a domain — live (synchronous), no polling needed.
 *  DataForSEO doesn't return a direct dofollow/nofollow split of backlinks, only a
 *  nofollow-attribute count among referring links — nofollowLinks uses that count,
 *  dofollowLinks is the remainder of the total (both derived from real measured
 *  fields, not estimated). */
export async function getBacklinksSummary(domain: string): Promise<BacklinksSummary | null> {
  const data = await dfsPost<BacklinksSummaryResponse>('/v3/backlinks/summary/live', [
    { target: domain, internal_list_limit: 10 },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null
  const result = task.result?.[0]
  if (!result) return null
  const totalBacklinks = result.backlinks ?? 0
  const nofollowLinks = Math.min(result.referring_links_attributes?.nofollow ?? 0, totalBacklinks)
  return {
    totalBacklinks,
    referringDomains: result.referring_domains ?? 0,
    referringIPs: result.referring_ips ?? 0,
    spamScore: result.backlinks_spam_score ?? 0,
    brokenBacklinks: result.broken_backlinks ?? 0,
    nofollowLinks,
    dofollowLinks: totalBacklinks - nofollowLinks,
    rank: result.rank ?? 0,
  }
}

/**
 * Backlink rank (0-1000) for many domains in one call.
 *
 * `/v3/backlinks/summary/live` accepts exactly one task per request — it answers a batch with
 * `40000 You can set only one task at a time` for every entry after the first, which is a
 * success-shaped response containing failures. This endpoint is the batched equivalent, and
 * measured 2026-09-23 it charged $0.0243 for eight domains: the same as one summary call, so
 * additional domains in a batch are effectively free.
 *
 * Returns raw ranks. The "is a 0 real?" question belongs to `domain-authority.ts`, which is
 * where every consumer should read this through.
 */
export async function getBulkDomainRanks(targets: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (targets.length === 0) return out

  const data = await dfsPost<BulkRanksResponse>('/v3/backlinks/bulk_ranks/live', [{ targets }])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return out

  for (const item of task.result?.[0]?.items ?? []) {
    if (item.target) out.set(item.target, item.rank ?? 0)
  }
  return out
}

// ─── Traffic estimate ──────────────────────────────────────────────────────────

type TrafficEstimateResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{ target: string; metrics?: { organic?: { etv?: number } } }>
    }> | null
  }>
}

/** Real estimated monthly organic traffic (US, Google) for a domain — a genuine zero
 *  (no ranking keywords) is a valid result, distinct from a failed lookup (null). */
export async function getTrafficEstimate(domain: string): Promise<number | null> {
  const data = await dfsPost<TrafficEstimateResponse>('/v3/dataforseo_labs/google/bulk_traffic_estimation/live', [
    { targets: [domain], location_code: 2840, language_code: 'en' },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null
  const item = task.result?.[0]?.items?.[0]
  if (!item) return null
  return Math.round(item.metrics?.organic?.etv ?? 0)
}

// ─── Keyword metrics (rank tracker) ───────────────────────────────────────────

type SearchVolumeResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      keyword: string
      search_volume?: number | null
      cpc?: number | null
      monthly_searches?: Array<{ year: number; month: number; search_volume: number }>
    }> | null
  }>
}

type KeywordDifficultyResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{ keyword: string; keyword_difficulty?: number | null }>
    }> | null
  }>
}

export interface KeywordMetrics {
  searchVolume: number | null
  difficulty: number | null
  /** Real CPC (USD) — same response as searchVolume, just wasn't extracted before. */
  cpc: number | null
  /** Computed from the same response's monthly_searches (most recent 3 months vs the
   *  3 before that) — not a DataForSEO field itself, but derived from real numbers
   *  rather than guessed. Null when there's not enough history to compare. */
  trend: 'rising' | 'falling' | 'stable' | null
}

function computeTrend(monthly?: Array<{ year: number; month: number; search_volume: number }>): 'rising' | 'falling' | 'stable' | null {
  if (!monthly || monthly.length < 6) return null
  // DataForSEO returns these newest-first.
  const recent3 = monthly.slice(0, 3).reduce((sum, m) => sum + m.search_volume, 0) / 3
  const prior3 = monthly.slice(3, 6).reduce((sum, m) => sum + m.search_volume, 0) / 3
  if (prior3 === 0) return null
  const change = (recent3 - prior3) / prior3
  if (change > 0.15) return 'rising'
  if (change < -0.15) return 'falling'
  return 'stable'
}

/** Real search volume + keyword difficulty for a batch of keywords — one call each,
 *  not per-keyword. A keyword missing from the results (low-volume/unrecognized) maps
 *  to null rather than a guessed number; a failed call leaves every keyword null. */
export async function getKeywordMetrics(
  keywords: string[],
  targetLocation: string
): Promise<Map<string, KeywordMetrics>> {
  const locationCode = ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US
  const languageCode = ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en'

  const [volumeData, difficultyData] = await Promise.all([
    dfsPost<SearchVolumeResponse>('/v3/keywords_data/google_ads/search_volume/live', [
      { keywords, location_code: locationCode, language_code: languageCode },
    ]),
    dfsPost<KeywordDifficultyResponse>('/v3/dataforseo_labs/google/bulk_keyword_difficulty/live', [
      { keywords, location_code: locationCode, language_code: languageCode },
    ]),
  ])

  const result = new Map<string, KeywordMetrics>(keywords.map(kw => [kw, { searchVolume: null, difficulty: null, cpc: null, trend: null }]))

  const volumeTask = volumeData?.tasks?.[0]
  if (volumeTask?.status_code === 20000) {
    for (const row of volumeTask.result ?? []) {
      if (result.has(row.keyword)) {
        result.set(row.keyword, {
          ...result.get(row.keyword)!,
          searchVolume: row.search_volume ?? null,
          cpc: row.cpc ?? null,
          trend: computeTrend(row.monthly_searches),
        })
      }
    }
  }

  const difficultyTask = difficultyData?.tasks?.[0]
  if (difficultyTask?.status_code === 20000) {
    for (const item of difficultyTask.result?.[0]?.items ?? []) {
      if (result.has(item.keyword)) result.set(item.keyword, { ...result.get(item.keyword)!, difficulty: item.keyword_difficulty ?? null })
    }
  }

  return result
}

// ─── Search intent (ranking engine) ────────────────────────────────────────────

type SearchIntentResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{ keyword: string; keyword_intent?: { label?: string } | null }>
    }> | null
  }>
}

/** Real primary search intent (informational/navigational/commercial/transactional)
 *  per keyword. A keyword missing from the results maps to null, same convention as
 *  getKeywordMetrics — not guessed. */
export async function getSearchIntent(keywords: string[], targetLocation: string): Promise<Map<string, string | null>> {
  const languageCode = ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en'
  const result = new Map<string, string | null>(keywords.map(kw => [kw, null]))

  const data = await dfsPost<SearchIntentResponse>('/v3/dataforseo_labs/google/search_intent/live', [
    { keywords, language_code: languageCode },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return result

  for (const item of task.result?.[0]?.items ?? []) {
    if (result.has(item.keyword) && item.keyword_intent?.label) {
      result.set(item.keyword, item.keyword_intent.label)
    }
  }
  return result
}

// ─── Related keywords (ranking engine) ─────────────────────────────────────────

type RelatedKeywordsResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{
        keyword_data?: {
          keyword?: string
          keyword_info?: { search_volume?: number }
          keyword_properties?: { keyword_difficulty?: number }
        }
      }>
    }> | null
  }>
}

export type RelatedKeyword = { keyword: string; volume: number; difficulty: number }

/** Real related keywords for a seed keyword, with real volume/difficulty — the
 *  response's first item is always the seed keyword itself, filtered out here since
 *  callers want *other* keywords, not the one they already searched. */
export async function getRelatedKeywords(
  keyword: string,
  targetLocation: string,
  limit = 6,
  depth = 2
): Promise<RelatedKeyword[] | null> {
  const locationCode = ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US
  const languageCode = ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en'

  // depth defaults to 1 server-side, which only explores directly-related terms and
  // tops out well short of most `limit` values (e.g. 9 items for a 25-item request on
  // "content marketing"). depth 2 is the default here because it fills small limits
  // cheaply, but it has its own ceiling -- "seo audit tool" exhausts at 39 items no
  // matter how high `limit` goes. Callers wanting a large set should pass depth 3,
  // which returned 112 for that same seed at roughly 1.5x the cost.
  const data = await dfsPost<RelatedKeywordsResponse>('/v3/dataforseo_labs/google/related_keywords/live', [
    { keyword, location_code: locationCode, language_code: languageCode, limit: limit + 1, depth },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null

  return (task.result?.[0]?.items ?? [])
    .filter(item => item.keyword_data?.keyword && item.keyword_data.keyword !== keyword)
    .slice(0, limit)
    .map(item => ({
      keyword: item.keyword_data!.keyword!,
      volume: item.keyword_data!.keyword_info?.search_volume ?? 0,
      difficulty: item.keyword_data!.keyword_properties?.keyword_difficulty ?? 0,
    }))
}

type KeywordSuggestionsResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{
        keyword?: string
        keyword_info?: { search_volume?: number }
        keyword_properties?: { keyword_difficulty?: number }
      }>
    }> | null
  }>
}

/** Keywords that contain the seed phrase — the long-tail variants ("seo audit tool
 *  free", "free seo audit tool", "seo site audit tool"). Distinct from
 *  getRelatedKeywords, which returns semantic neighbours that need not contain the
 *  seed at all; between them they cover what Ahrefs splits into "Matching terms" and
 *  "Related terms". Note the flatter response shape: fields sit directly on the item
 *  here, not nested under `keyword_data` as related_keywords nests them. */
export async function getKeywordSuggestions(
  keyword: string,
  targetLocation: string,
  limit = 100
): Promise<RelatedKeyword[] | null> {
  const data = await dfsPost<KeywordSuggestionsResponse>('/v3/dataforseo_labs/google/keyword_suggestions/live', [
    {
      keyword,
      location_code: ORGANIC_LOCATION_CODES[targetLocation] ?? ORGANIC_LOCATION_CODES.US,
      language_code: ORGANIC_LANGUAGE_CODES[targetLocation] ?? 'en',
      limit,
    },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null

  return (task.result?.[0]?.items ?? [])
    .filter(item => item.keyword && item.keyword !== keyword)
    .map(item => ({
      keyword: item.keyword!,
      volume: item.keyword_info?.search_volume ?? 0,
      difficulty: item.keyword_properties?.keyword_difficulty ?? 0,
    }))
}

/**
 * Full keyword set for a seed: phrase-matching suggestions plus semantic neighbours,
 * de-duplicated and capped.
 *
 * Either source alone under-delivers. related_keywords is bounded by its own tree and
 * exhausts around 39 items at depth 2 for a typical seed, which is why this tool used
 * to return 26 keywords total; keyword_suggestions only ever returns phrases containing
 * the seed, so it misses adjacent topics. Run together they reach the ~150 a research
 * tool is expected to produce.
 *
 * Both calls are independent, so one failing still yields the other's results.
 */
/** Keywords returned per seed. Google Ads search_volume is flat-rate per call rather
 *  than per keyword, so raising this from the old 25 costs very little: measured on a
 *  real seed, metrics for 131 keywords cost $0.145 against $0.120 for 26. */
export const KEYWORDS_PER_SEED = 150

export async function discoverKeywords(
  seed: string,
  targetLocation: string,
  max = KEYWORDS_PER_SEED
): Promise<RelatedKeyword[]> {
  const [suggestions, related] = await Promise.all([
    getKeywordSuggestions(seed, targetLocation, max).catch(() => null),
    getRelatedKeywords(seed, targetLocation, Math.ceil(max / 2), 3).catch(() => null),
  ])

  // Suggestions first: containing the seed phrase makes them the more reliably
  // on-topic half, so they win the cap when the union overflows.
  //
  // Both endpoints drop the seed themselves, but only on an exact string match — a
  // seed typed "SEO Audit Tool" would come back alongside "seo audit tool" and land as
  // a second, near-identical row. Compared case-insensitively here for that reason.
  const seedKey = seed.trim().toLowerCase()
  const byKeyword = new Map<string, RelatedKeyword>()
  for (const k of [...(suggestions ?? []), ...(related ?? [])]) {
    const key = k.keyword.trim().toLowerCase()
    if (key === seedKey || byKeyword.has(key)) continue
    byKeyword.set(key, k)
  }
  return [...byKeyword.values()].slice(0, max)
}

// ─── Bulk referring domains (ranking engine competitor table) ─────────────────

type BulkReferringDomainsResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{ items?: Array<{ target: string; referring_domains?: number }> }> | null
  }>
}

/** Real referring-domain counts for many domains in one call — the same aggregate
 *  count getBacklinksSummary returns for a single domain, but batched (up to 1000
 *  targets per DataForSEO's own limit) rather than one request per competitor.
 *  A target DataForSEO has no data for reports a real 0, indistinguishable here from
 *  "confirmed zero referring domains" — acceptable for real, already-ranking SERP
 *  domains, where a genuine zero is very unlikely. */
export async function getBulkReferringDomains(domains: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  if (domains.length === 0) return result

  const data = await dfsPost<BulkReferringDomainsResponse>('/v3/backlinks/bulk_referring_domains/live', [
    { targets: domains },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return result

  for (const item of task.result?.[0]?.items ?? []) {
    if (item.target) result.set(normalizeHost(item.target), item.referring_domains ?? 0)
  }
  return result
}

// ─── Review velocity ──────────────────────────────────────────────────────────

// Google Reviews has no synchronous "live" endpoint — only the async task_post/
// task_get pattern. A task in progress reports one of these two status_codes on
// task_get — confirmed live (2026-07-21 prod logs) that "Task Handed" is a real,
// distinct in-progress state, not an error: a real request got misreported as
// "Could not fetch review data" because only 40602 was treated as "keep polling"
// and 40601 fell through to the generic task_error branch instead.
const DFS_TASK_IN_QUEUE = 40602
const DFS_TASK_HANDED = 40601

type ReviewsTaskPostResponse = {
  tasks: Array<{ id?: string; status_code: number }>
}

type ReviewsTaskGetResponse = {
  tasks: Array<{
    status_code: number
    status_message?: string
    result: Array<{
      rating?: { value?: number; votes_count?: number }
      reviews_count?: number
      items?: Array<{
        type: string
        timestamp?: string
        rating?: { value?: number }
        review_text?: string
      }>
    }> | null
  }>
}

export type ReviewResult = {
  totalReviews: number
  rating: number
  reviews: Array<{
    date: string
    rating: number
    text: string
  }>
}

// Distinguishes "the task never finished in time" (place ID was almost certainly
// fine, DataForSEO's queue was just slow) from "DataForSEO rejected/failed the
// task outright" (place ID is more likely actually wrong) — the two warrant
// different user-facing messages, and previously both silently collapsed into a
// bare `null` with zero server-side log line to tell them apart.
export type ReviewFailure = { reason: 'timeout' | 'not_queued' | 'task_error'; detail: string }

/**
 * Google Reviews is task_post + task_get; there is no synchronous endpoint.
 *
 * Submitting and polling used to happen inside one request, which blocked for as long as
 * DataForSEO's queue took - up to a 110s budget, and measured at 76.1s
 * in production on 2026-08-22. That is far past the point where a signed-in POST can be
 * rejected for an expired session token, after the work is done and with no way for the
 * route to know. Split so the client does the waiting: submit returns a task id, and each
 * poll is its own short request.
 *
 * See CLAUDE.md, "Giving a signed-in route a maxDuration over 60".
 */
export async function submitReviewsTask(placeId: string): Promise<{ taskId: string } | ReviewFailure> {
  const postData = await dfsPost<ReviewsTaskPostResponse>('/v3/business_data/google/reviews/task_post', [
    {
      place_id: placeId,
      location_name: 'United States',
      language_code: 'en',
      sort_by: 'newest',
      depth: 100,
    },
  ])

  const postTask = postData?.tasks?.[0]
  if (!postTask?.id || postTask.status_code !== 20100) {
    const detail = `status_code=${postTask?.status_code ?? 'none'} (post request itself may have failed - no response body)`
    console.error(`[reviews] task_post did not queue for place_id=${placeId}: ${detail}`)
    return { reason: 'not_queued', detail }
  }
  return { taskId: postTask.id }
}

/**
 * One task_get. `pending` means the task is still queued and the caller should ask again -
 * it is a normal state, not a failure, and reporting it as one is how a real request got
 * shown as "Could not fetch review data" before 40601 was recognised alongside 40602.
 */
export async function pollReviewsTask(
  taskId: string
): Promise<ReviewResult | ReviewFailure | { pending: true }> {
  const getData = await dfsGet<ReviewsTaskGetResponse>(`/v3/business_data/google/reviews/task_get/${taskId}`)
  const task = getData?.tasks?.[0]

  if (task?.status_code === DFS_TASK_IN_QUEUE || task?.status_code === DFS_TASK_HANDED) {
    return { pending: true }
  }

  // A genuinely review-free business is a confirmed empty result, not a failed lookup -
  // surfacing it as "could not fetch review data" would be misleading.
  if (task?.status_code === DFS_NO_RESULTS) return { totalReviews: 0, rating: 0, reviews: [] }

  if (!task || task.status_code !== 20000) {
    const detail = `status_code=${task?.status_code ?? 'none'} status_message=${task?.status_message ?? 'n/a'}`
    console.error(`[reviews] task_get failed for taskId=${taskId}: ${detail}`)
    return { reason: 'task_error', detail }
  }

  const result = task.result?.[0]
  if (!result) {
    console.error(`[reviews] task_get returned status 20000 but no result for taskId=${taskId}`)
    return { reason: 'task_error', detail: 'empty result on success status' }
  }

  return {
    totalReviews: result.reviews_count ?? 0,
    rating: result.rating?.value ?? 0,
    reviews: (result.items ?? [])
      .filter(item => item.type === 'google_reviews_search')
      .map(item => ({
        date: item.timestamp ?? '',
        rating: item.rating?.value ?? 0,
        text: item.review_text ?? '',
      })),
  }
}

// ─── Competitor Spy (ranked keywords, referring domains, top pages) ───────────

type RankedKeywordsResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      total_count?: number
      items?: Array<{
        keyword_data?: { keyword?: string; keyword_info?: { search_volume?: number } }
        ranked_serp_element?: { serp_item?: { rank_absolute?: number; etv?: number } }
      }>
    }> | null
  }>
}

export type RankedKeyword = { keyword: string; position: number; volume: number; traffic: number }

/** Real keywords a domain ranks for (US, Google, live/synchronous — not the async
 *  task_post/task_get pattern reviews uses). `totalCount` comes free on the same
 *  response as the `limit`-capped `items`, so this covers both Competitor Spy's
 *  keyword list and its aggregate "Keywords Ranked" count in one call. */
export async function getRankedKeywords(
  domain: string,
  limit = 20,
  /**
   * `maxPosition` restricts results to keywords the domain ranks at or above that position.
   *
   * Off by default, so Competitor Spy keeps the full high-volume view it was built on. AI
   * Visibility sets it to 10, because it needs keywords that describe the *business* and raw
   * volume does not: measured 2026-09-23, semrush.com's highest-volume ranked keywords are
   * `stripchat`, `ome.tv` and `markkystreams`, which its traffic-analytics pages rank for.
   * Ordering by best position instead is no better — that surfaces dozens of position-1
   * rankings for 30-volume junk. Top-10 positions ordered by volume is what actually returns
   * a recognisable picture of a business.
   */
  opts?: {
    maxPosition?: number
    /**
     * Market, as an ORGANIC_LOCATION_CODES key. US when absent, which every caller in the app
     * relies on. A UK business barely ranks in US data, so measuring one there returns a
     * handful of incidental keywords rather than what it is about.
     */
    location?: string
  }
): Promise<{ items: RankedKeyword[]; totalCount: number } | null> {
  const loc = opts?.location && ORGANIC_LOCATION_CODES[opts.location] ? opts.location : 'US'
  const data = await dfsPost<RankedKeywordsResponse>('/v3/dataforseo_labs/google/ranked_keywords/live', [
    {
      target: domain, location_code: ORGANIC_LOCATION_CODES[loc], language_code: ORGANIC_LANGUAGE_CODES[loc], limit,
      order_by: ['keyword_data.keyword_info.search_volume,desc'],
      ...(opts?.maxPosition
        ? { filters: [['ranked_serp_element.serp_item.rank_absolute', '<=', opts.maxPosition]] }
        : {}),
    },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null
  const result = task.result?.[0]
  if (!result) return null
  const items = (result.items ?? [])
    .filter(item => item.keyword_data?.keyword && item.ranked_serp_element?.serp_item)
    .map(item => ({
      keyword: item.keyword_data!.keyword!,
      position: item.ranked_serp_element!.serp_item!.rank_absolute ?? 0,
      volume: item.keyword_data!.keyword_info?.search_volume ?? 0,
      traffic: Math.round(item.ranked_serp_element!.serp_item!.etv ?? 0),
    }))
  return { items, totalCount: result.total_count ?? items.length }
}

type ReferringDomainsResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{ domain?: string; backlinks?: number; rank?: number }>
    }> | null
  }>
}

export type ReferringDomain = { domain: string; links: number; da: number }

/** Real top referring domains for a domain, each with DataForSEO's own domain-level
 *  `rank` — a different scale/algorithm than Moz's Domain Authority (see the
 *  daFromOPR-adjacent authority scaling in analyze/route.ts), observed live in the
 *  0-1000+ range, clamped and scaled down to the same 0-100 display range the UI
 *  already uses for the OpenPageRank-derived `da` field, purely for a consistent
 *  on-screen scale — not a claim that the two scores are the same metric. */
export async function getReferringDomains(domain: string, limit = 8): Promise<ReferringDomain[] | null> {
  const data = await dfsPost<ReferringDomainsResponse>('/v3/backlinks/referring_domains/live', [
    { target: domain, limit, order_by: ['backlinks,desc'] },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null
  const result = task.result?.[0]
  if (!result) return null
  return (result.items ?? [])
    .filter(item => item.domain)
    .map(item => ({
      domain: item.domain!,
      links: item.backlinks ?? 0,
      da: Math.round(Math.min(1000, Math.max(0, item.rank ?? 0)) / 10),
    }))
}

type RelevantPagesResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{ page_address?: string; metrics?: { organic?: { etv?: number } } }>
    }> | null
  }>
}

export type TopPage = { title: string; url: string; traffic: number }

/** Real top pages by estimated organic traffic for a domain. This endpoint returns
 *  no human-readable title — `title` is derived from the URL path since DataForSEO
 *  doesn't supply one here, so it'll be lower-fidelity than a scraped <title> tag;
 *  acceptable given this only backs a supplementary "top pages" list, not the
 *  primary metric. */
export async function getTopPagesByTraffic(domain: string, limit = 5): Promise<TopPage[] | null> {
  const data = await dfsPost<RelevantPagesResponse>('/v3/dataforseo_labs/google/relevant_pages/live', [
    { target: domain, location_code: 2840, language_code: 'en', limit, order_by: ['metrics.organic.etv,desc'] },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null
  const result = task.result?.[0]
  if (!result) return null
  return (result.items ?? [])
    .filter(item => item.page_address)
    .map(item => {
      const url = item.page_address!
      const path = url.replace(/^https?:\/\/[^/]+/, '') || '/'
      const title = path === '/' ? 'Home' : path.split('/').filter(Boolean).pop()!.replace(/[-_]/g, ' ').replace(/\.\w+$/, '')
      return {
        title: title.charAt(0).toUpperCase() + title.slice(1),
        url: path,
        traffic: Math.round(item.metrics?.organic?.etv ?? 0),
      }
    })
}

type DomainIntersectionResponse = {
  tasks: Array<{
    status_code: number
    result: Array<{
      items?: Array<{
        keyword_data?: {
          keyword?: string
          keyword_info?: { search_volume?: number }
          keyword_properties?: { keyword_difficulty?: number }
        }
        second_domain_serp_element?: unknown
      }>
    }> | null
  }>
}

export type GapKeyword = { keyword: string; volume: number; difficulty: number }

/** Real "gap" keywords: keywords `competitorDomain` ranks for that `userDomain` does
 *  not. Verified live (2026-07-22) that `intersections: false` with
 *  target1=competitor/target2=user returns exactly this — every item has a
 *  `first_domain_serp_element` (competitor's ranking) and no `second_domain_serp_element`
 *  at all (confirmed by inspecting real API responses, not assumed from docs); this
 *  function filters defensively on that absence in case a future item does carry one.
 *  This endpoint doesn't accept an `order_by` param (rejected with a 40501 on a live
 *  test) — items come back in the API's own default order. */
export async function getDomainIntersectionGaps(userDomain: string, competitorDomain: string, limit = 10): Promise<GapKeyword[] | null> {
  const data = await dfsPost<DomainIntersectionResponse>('/v3/dataforseo_labs/google/domain_intersection/live', [
    { target1: competitorDomain, target2: userDomain, location_code: 2840, language_code: 'en', intersections: false, limit },
  ])
  const task = data?.tasks?.[0]
  if (!task || task.status_code !== 20000) return null
  const result = task.result?.[0]
  if (!result) return null
  return (result.items ?? [])
    .filter(item => item.keyword_data?.keyword && !item.second_domain_serp_element)
    .map(item => ({
      keyword: item.keyword_data!.keyword!,
      volume: item.keyword_data!.keyword_info?.search_volume ?? 0,
      difficulty: item.keyword_data!.keyword_properties?.keyword_difficulty ?? 0,
    }))
}
