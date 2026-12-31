/**
 * AI Search Readiness — the free, no-signup audit behind the homepage and
 * /tools/ai-search-readiness.
 *
 * Three rules shaped this module, and they are the reason it looks the way it does:
 *
 * 1. **It costs nothing to run.** Every check is deterministic parsing of pages we fetch
 *    ourselves. No DataForSEO, no model call, no vendor of any kind. That is what makes it
 *    safe to hand to anonymous visitors five times a day: the only spend is bandwidth.
 *    It is also why the result is instant, which matters more for a landing page than
 *    depth does.
 *
 * 2. **Nothing is estimated, inferred or invented.** Every point in the score traces to
 *    something measured on the page. Where a thing could not be measured — robots.txt did
 *    not load, say — the category says so rather than scoring it as a pass or a fail. A
 *    free audit that guesses is worth less than no audit, because the first thing a
 *    visitor does is check it against a site they know.
 *
 * 3. **The HTML is untrusted and does not leave here as raw text.** Only the structured
 *    signals and findings below travel onward, and the two site-authored strings that do
 *    travel — the page title and the detected site name — are length-capped. This is a
 *    public endpoint: whatever it returns, a stranger chose the input for.
 *
 * Polarity note, because this repo already has a score pointing the other way:
 * `scoreOpportunity` in opportunity-score.ts measures the *share of checks failed* — high
 * means a good sales prospect. This one measures readiness — high means a healthy site.
 * They are deliberately separate functions over separate signals; do not merge them.
 */

import {
  fetchGuarded, analyzeHomepage, bodyState, type FetchFailure, type SEOFinding, type SEOSignals,
} from './homepage-seo-check'
import { isBotCheck } from './bot-check'
import { linkAuthority, type LinkAuthority } from './link-authority'

/** Above the fetcher's 2MB default: docs.stripe.com alone is 1.9MB, and a page cut short here
 *  gets no score at all. */
const PAGE_MAX_BYTES = 5 * 1024 * 1024

/** Budget for the two small side files. The page fetch has its own inside fetchGuarded. */
const SIDE_FILE_TIMEOUT_MS = 4_000

/** robots.txt and llms.txt are text files. Anything past this is not one. */
const SIDE_FILE_MAX_BYTES = 256 * 1024

const UA = 'Mozilla/5.0 (compatible; Optmizly-Readiness/1.0; +https://optmizly.com)'

/** Site-authored strings are echoed to the browser, so they are capped like the ones in
 *  homepage-seo-check. Nothing here reaches a prompt, but the cap costs nothing. */
const MAX_ECHOED_CHARS = 200

/**
 * The crawlers that actually decide whether a page can appear in an AI answer.
 *
 * Split by what blocking one costs you, because they are not interchangeable and a single
 * "blocks AI crawlers: yes/no" verdict would be wrong for most sites:
 *
 *   - `answer` agents fetch a page live to answer a question a user is asking right now.
 *     Blocking them removes you from that answer.
 *   - `training` agents collect corpora. Blocking them is a legitimate, common editorial
 *     choice with no effect on live retrieval, so it is reported, never scored against.
 */
const AI_CRAWLERS: Array<{ token: string; label: string; kind: 'answer' | 'training' }> = [
  { token: 'gptbot', label: 'GPTBot (OpenAI)', kind: 'training' },
  { token: 'chatgpt-user', label: 'ChatGPT-User (live answers)', kind: 'answer' },
  { token: 'oai-searchbot', label: 'OAI-SearchBot (ChatGPT Search)', kind: 'answer' },
  { token: 'perplexitybot', label: 'PerplexityBot', kind: 'answer' },
  { token: 'perplexity-user', label: 'Perplexity-User (live answers)', kind: 'answer' },
  { token: 'claudebot', label: 'ClaudeBot (Anthropic)', kind: 'training' },
  { token: 'claude-user', label: 'Claude-User (live answers)', kind: 'answer' },
  { token: 'claude-searchbot', label: 'Claude-SearchBot (Claude search)', kind: 'answer' },
  { token: 'claude-web', label: 'Claude-Web (live answers)', kind: 'answer' },
  // NOT AI Overviews, despite what this label used to claim. Google's documentation is
  // explicit that AI features are part of Search and that "robots.txt directives for Googlebot
  // is the control" for them, while Google-Extended governs only whether content improves
  // Gemini apps and the Vertex AI generative APIs. Blocking it does not remove a page from AI
  // Overviews — the controls for that are nosnippet / max-snippet / data-nosnippet, checked
  // separately below. The old label sent people to block the wrong thing believing they had
  // opted out of the highest-volume AI surface there is.
  // https://developers.google.com/search/docs/appearance/ai-features
  { token: 'google-extended', label: 'Google-Extended (Gemini apps, Vertex AI training)', kind: 'training' },
  { token: 'ccbot', label: 'CCBot (Common Crawl)', kind: 'training' },
  { token: 'bingbot', label: 'Bingbot (Copilot)', kind: 'answer' },
]

const QUESTION_STARTERS = /^(how|what|why|when|where|who|which|can|do|does|is|are|should|will)\b/i

export type ReadinessLevel = 'strong' | 'moderate' | 'weak' | 'unknown'

export interface ReadinessCategory {
  id: string
  label: string
  /** What this category is measuring, in the visitor's language. */
  blurb: string
  /** 0-100, or null when nothing could be measured. Null never scores as zero. */
  score: number | null
  weight: number
  level: ReadinessLevel
  /** One line stating what was actually found. */
  detail: string
  /** One line saying why the score is what it is: checks passed, and which were not. */
  reason: string
}

/** Why a page got no score. */
export type UnanalyzedReason =
  | 'bot-check' | 'blocked' | 'timeout' | 'http-error' | 'not-html' | 'empty' | 'truncated' | 'js-shell'

export interface ReadinessAction {
  category: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  title: string
  /** What was measured. */
  detail: string
  /** What to do about it. */
  fix: string
}

export interface ReadinessReport {
  url: string
  finalUrl: string
  /**
   * On-page AI readiness, 0-100: how well this page is built for an engine to extract and cite.
   * Null whenever `unanalyzed` is set. Links, traffic and fame are never an input — see
   * `authority`, which sits beside this number and is deliberately not averaged into it.
   */
  score: number | null
  authority: LinkAuthority
  level: ReadinessLevel
  categories: ReadinessCategory[]
  actions: ReadinessAction[]
  /** Plain-language notes about what the audit could and could not see. */
  limits: string[]
  /**
   * Set when the page could not be fully read. `categories` is then empty and only robots.txt
   * was assessed; `crawlers` is null when that could not be read either.
   */
  unanalyzed?: {
    reason: UnanalyzedReason
    message: string
    crawlers: { answer: string[]; training: string[] } | null
  }
  measuredAt: string
}

/** Everything the parsers found. Kept separate from the scoring so the score stays a pure
 *  function of measurements, the same discipline opportunity-score.ts uses. */
interface AiSignals {
  faqSchema: boolean
  howToSchema: boolean
  organizationSchema: boolean
  articleSchema: boolean
  breadcrumbSchema: boolean
  sameAsPresent: boolean
  authorPresent: boolean
  datePresent: boolean
  questionHeadings: number
  totalHeadings: number
  listCount: number
  tableCount: number
  paragraphCount: number
  textLength: number
  htmlLength: number
  scriptCount: number
  ogTitlePresent: boolean
  siteName: string | null
  /** null when robots.txt could not be read at all. */
  robots: RobotsVerdict | null
  llmsTxt: boolean
  /**
   * Snippet suppression, which is what actually keeps a page out of AI Overviews and AI Mode.
   *
   * Those are Search features: inclusion follows Googlebot, and what they may quote is governed
   * by nosnippet / max-snippet / data-nosnippet — not by Google-Extended, which only affects
   * Gemini apps and Vertex AI training. A page can be perfectly crawlable, score well on
   * everything else here, and still be unquotable because of one meta tag. Ahrefs' own index
   * puts AI Overviews and AI Mode at the overwhelming majority of brand mentions, so this is
   * not a footnote.
   */
  snippets: {
    /** `nosnippet` in a robots meta tag or X-Robots-Tag: no text snippet may be shown at all. */
    noSnippet: boolean
    /** `max-snippet:0` is equivalent to nosnippet; a small positive cap still starves a quote. */
    maxSnippet: number | null
    /** `data-nosnippet` attributes in the body, which suppress specific passages. */
    dataNoSnippetCount: number
  }
}

interface RobotsVerdict {
  reachable: boolean
  /** Crawlers explicitly disallowed from the whole site. */
  blocked: Array<{ label: string; kind: 'answer' | 'training' }>
  /** True when `User-agent: *` disallows everything. */
  blocksEveryone: boolean
}

// ─── Fetch helpers ────────────────────────────────────────────────────────────

/**
 * Fetch a small text file from the same origin.
 *
 * Same SSRF rules as the page fetch — the origin came from a stranger's input, and being
 * "the same host we already fetched" is not a reason to skip the check, since a redirect
 * could have moved us. Returns null on anything unexpected; a missing robots.txt is a
 * normal, common state and never an error.
 */
async function fetchSideFile(origin: string, path: string): Promise<string | null> {
  let target: string
  try {
    target = new URL(path, origin).toString()
  } catch {
    return null
  }

  // fetchGuarded rather than fetch, for the same reason the page fetch uses it: the address
  // approved by the private-range check has to be the address the socket connects to. These
  // two requests were left on plain fetch when the page fetch was pinned, which meant a
  // rebinding attack simply moved one door along — to an internal /robots.txt instead of an
  // internal homepage.
  const res = await fetchGuarded(target, {
    timeoutMs: SIDE_FILE_TIMEOUT_MS,
    accept: 'text/plain,*/*',
    // Identify as the readiness tool rather than as Client Finder. A site owner reading
    // their logs should be able to tell which of ours asked for their robots.txt.
    userAgent: UA,
    // Some hosts answer every path with the HTML app shell. A robots.txt that is actually a
    // web page would otherwise parse as "no rules", which reads as "everything allowed".
    rejectHtml: true,
    maxBytes: SIDE_FILE_MAX_BYTES,
  })
  if (!res) return null

  return res.body.length > SIDE_FILE_MAX_BYTES ? res.body.slice(0, SIDE_FILE_MAX_BYTES) : res.body
}

// ─── robots.txt ───────────────────────────────────────────────────────────────

/**
 * Which of the AI crawlers a robots.txt shuts out of the whole site.
 *
 * Deliberately narrow: it answers "is this agent disallowed from `/`", not "can this agent
 * reach page X". Path-level matching is a real robots.txt parser's job and this audit
 * looks at one page. A site that blocks only /admin correctly reports as not blocking.
 */
function parseRobots(txt: string): RobotsVerdict {
  const lines = txt.split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean)

  // A group is one or more consecutive User-agent lines followed by its rules.
  const groups: Array<{ agents: string[]; disallowAll: boolean }> = []
  let current: { agents: string[]; disallowAll: boolean } | null = null
  let readingAgents = false

  for (const line of lines) {
    const [rawField, ...rest] = line.split(':')
    const field = rawField.trim().toLowerCase()
    const value = rest.join(':').trim()

    if (field === 'user-agent') {
      if (!current || !readingAgents) {
        current = { agents: [], disallowAll: false }
        groups.push(current)
        readingAgents = true
      }
      current.agents.push(value.toLowerCase())
      continue
    }

    if (!current) continue
    readingAgents = false

    // "Disallow: /" bars the whole site. "Disallow:" with no value is the explicit
    // opposite — it allows everything — so the empty case must not match.
    if (field === 'disallow' && value === '/') current.disallowAll = true
    // An explicit "Allow: /" after a blanket disallow re-opens the site for that agent.
    if (field === 'allow' && value === '/') current.disallowAll = false
  }

  const blocked: RobotsVerdict['blocked'] = []
  for (const crawler of AI_CRAWLERS) {
    const named = groups.find(g => g.agents.includes(crawler.token))
    const wildcard = groups.find(g => g.agents.includes('*'))
    // A named group wins outright over the wildcard, which is how robots.txt precedence
    // works: the most specific matching group applies and the others are ignored.
    const applicable = named ?? wildcard
    if (applicable?.disallowAll) blocked.push({ label: crawler.label, kind: crawler.kind })
  }

  const wildcardGroup = groups.find(g => g.agents.includes('*'))
  return { reachable: true, blocked, blocksEveryone: !!wildcardGroup?.disallowAll }
}

// ─── HTML parsing ─────────────────────────────────────────────────────────────

/** Strip scripts, styles and tags to get at the text a crawler without a JS engine sees. */
function visibleText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function collectJsonLd(html: string): unknown[] {
  const out: unknown[] = []
  const blocks = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) ?? []
  for (const block of blocks.slice(0, 20)) {
    const body = block.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '')
    try {
      out.push(JSON.parse(body))
    } catch {
      // Malformed JSON-LD is common and is not worth failing the audit over. It is
      // reported through schemaPresent being false rather than as a parse error.
    }
  }
  return out
}

/** Walk a JSON-LD graph collecting @type values and noting a few keys we care about. */
function walkJsonLd(node: unknown, seen: { types: Set<string>; keys: Set<string> }, depth = 0): void {
  if (depth > 8 || node === null || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node.slice(0, 60)) walkJsonLd(item, seen, depth + 1)
    return
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const lowerKey = key.toLowerCase()
    if (lowerKey === '@type') {
      const types = Array.isArray(value) ? value : [value]
      for (const t of types) if (typeof t === 'string') seen.types.add(t.toLowerCase())
    } else {
      seen.keys.add(lowerKey)
    }
    walkJsonLd(value, seen, depth + 1)
  }
}

function metaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const pattern = new RegExp(
      `<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`,
      'i'
    )
    const tag = html.match(pattern)?.[0]
    if (!tag) continue
    const content = tag.match(/content=["']([^"']*)["']/i)?.[1]
    if (content?.trim()) return content.trim()
  }
  return null
}

/**
 * Snippet directives from the robots and googlebot meta tags, plus body `data-nosnippet`.
 *
 * Only the meta tags are visible here: `fetchHomepage` returns body, status and content-type but
 * not response headers, so an `X-Robots-Tag: nosnippet` set at the server is missed. That is
 * declared in the report's `limits` rather than left to look like a pass.
 *
 * `max-snippet:-1` means no limit and is not a restriction. `max-snippet:0` is equivalent to
 * nosnippet. A small positive value is not scored as a failure but is worth reporting, because
 * an engine cannot lift a useful answer from forty characters.
 */
function parseSnippetDirectives(html: string): AiSignals['snippets'] {
  const directives: string[] = []
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0]
    const name = tag.match(/name=["']([^"']+)["']/i)?.[1]?.toLowerCase().trim()
    if (name !== 'robots' && name !== 'googlebot') continue
    const content = tag.match(/content=["']([^"']*)["']/i)?.[1]
    if (content) directives.push(...content.toLowerCase().split(',').map(s => s.trim()))
  }

  const maxRaw = directives
    .map(d => d.match(/^max-snippet\s*:\s*(-?\d+)$/)?.[1])
    .find(v => v !== undefined)
  const maxSnippet = maxRaw === undefined ? null : Number(maxRaw)

  return {
    noSnippet: directives.includes('nosnippet'),
    // -1 is "no limit", so it is not a cap at all.
    maxSnippet: maxSnippet === null || maxSnippet < 0 ? null : maxSnippet,
    dataNoSnippetCount: (html.match(/\bdata-nosnippet\b/gi) ?? []).length,
  }
}

function parseAiSignals(html: string, robots: RobotsVerdict | null, llmsTxt: boolean): AiSignals {
  const seen = { types: new Set<string>(), keys: new Set<string>() }
  for (const block of collectJsonLd(html)) walkJsonLd(block, seen)

  // Back-referenced closing tag and no 300-character cap on the content, both deliberate.
  // The cap silently dropped any heading carrying more than 300 characters of inner markup,
  // and a heading with markup inside it is the normal case, not the exotic one: a Tailwind
  // class string, an inline-styled link, or the W3C's own accordion pattern (`<h3><button>`)
  // all blow past 300, and the heading then vanished from the count entirely. Our own
  // /pricing measured zero question-style headings while serving eight. Back-referencing the
  // level also stops an `<h2>...</h3>` mismatch pairing up across two real headings. This is
  // the same shape homepage-seo-check.ts has always used for its hierarchy check.
  const headings = [...html.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
  const headingTexts = headings.map(m => visibleText(m[2])).filter(Boolean)
  const questionHeadings = headingTexts.filter(
    t => t.trim().endsWith('?') || QUESTION_STARTERS.test(t.trim())
  ).length

  const text = visibleText(html)

  return {
    faqSchema: seen.types.has('faqpage') || seen.types.has('qapage'),
    howToSchema: seen.types.has('howto'),
    organizationSchema:
      seen.types.has('organization') || seen.types.has('localbusiness') ||
      seen.types.has('person') || seen.types.has('website'),
    articleSchema:
      seen.types.has('article') || seen.types.has('blogposting') ||
      seen.types.has('newsarticle') || seen.types.has('product'),
    breadcrumbSchema: seen.types.has('breadcrumblist'),
    sameAsPresent: seen.keys.has('sameas'),
    authorPresent:
      seen.keys.has('author') ||
      !!metaContent(html, ['author', 'article:author']) ||
      /rel=["']author["']/i.test(html),
    datePresent:
      seen.keys.has('datepublished') || seen.keys.has('datemodified') ||
      !!metaContent(html, ['article:published_time', 'article:modified_time']) ||
      /<time[^>]+datetime=/i.test(html),
    questionHeadings,
    totalHeadings: headingTexts.length,
    listCount: (html.match(/<(ul|ol)\b/gi) ?? []).length,
    tableCount: (html.match(/<table\b/gi) ?? []).length,
    paragraphCount: (html.match(/<p\b/gi) ?? []).length,
    textLength: text.length,
    htmlLength: html.length,
    scriptCount: (html.match(/<script\b/gi) ?? []).length,
    ogTitlePresent: !!metaContent(html, ['og:title']),
    siteName: metaContent(html, ['og:site_name'])?.slice(0, MAX_ECHOED_CHARS) ?? null,
    robots,
    llmsTxt,
    snippets: parseSnippetDirectives(html),
  }
}

// ─── Scoring ──────────────────────────────────────────────────────────────────

/**
 * Sub-scores are each 0-100 over their own checks, then combined by weight.
 *
 * Weights sum to 100 and are asserted at module load, the same guard opportunity-score.ts
 * uses — a silent 95 would rescale every score without anything failing.
 *
 * A category that could not be measured scores null and is dropped from BOTH sides of the
 * average, so an unreachable robots.txt cannot quietly cost a site ten points.
 */
const WEIGHTS = {
  technical: 15,
  onpage: 20,
  structure: 20,
  schema: 15,
  aeo: 18,
  geo: 12,
} as const

const WEIGHT_TOTAL = Object.values(WEIGHTS).reduce((a, b) => a + b, 0)
if (WEIGHT_TOTAL !== 100) {
  throw new Error(`AI readiness weights must sum to 100, got ${WEIGHT_TOTAL}`)
}

/** One check: whether it passed, and what to say when it did not. An empty string means an
 *  earlier shortfall already says it: a missing title is also not 20-65 characters long. */
type Check = [passed: boolean, shortfall: string]

/** Fraction of checks that passed, as 0-100. */
function pct(checks: Check[]): number {
  if (!checks.length) return 0
  return Math.round((checks.filter(([ok]) => ok).length / checks.length) * 100)
}

function reasonFor(checks: Check[], note = ''): string {
  const missed = checks.filter(([ok]) => !ok).map(([, shortfall]) => shortfall)
  const said = missed.filter(Boolean)
  return (missed.length
    ? `Passes ${checks.length - missed.length} of ${checks.length} checks. Falls short on: ${said.join('; ')}.`
    : `Passes all ${checks.length} checks.`) + note
}

function levelFor(score: number | null): ReadinessLevel {
  if (score === null) return 'unknown'
  if (score >= 75) return 'strong'
  if (score >= 45) return 'moderate'
  return 'weak'
}

/**
 * COPIED, on purpose, into the Chrome extension (`G:\optmizly-chrome-extension`,
 * `src/score.js`) so a page checked there and here cannot disagree about what a score means.
 * There is no shared build: the extension has no dependencies and this file reaches into
 * server-only code. **Change both, or the two products start telling one customer two
 * different things.** The copy carries the same note, and its tests pin the weights, the
 * 75/45 thresholds and the GEO cap so a silent divergence fails rather than drifts.
 */
export function scoreReadiness(seo: SEOSignals, ai: AiSignals): {
  score: number
  categories: ReadinessCategory[]
} {
  // ── Technical foundation
  const technicalChecks: Check[] = [
    [seo.https, 'no HTTPS'],
    [seo.viewportPresent, 'no mobile viewport'],
    [seo.canonicalPresent, 'no canonical tag'],
  ]
  const technical = pct(technicalChecks)

  // ── On-page basics
  const onpageChecks: Check[] = [
    [seo.titlePresent, 'no page title'],
    [seo.titlePresent && !seo.titleGeneric, seo.titlePresent ? 'title does not say what the page is about' : ''],
    [seo.titleLength >= 20 && seo.titleLength <= 65, seo.titlePresent ? 'title not 20-65 characters' : ''],
    [seo.metaDescriptionPresent, 'no meta description'],
    [seo.metaDescriptionLength >= 70 && seo.metaDescriptionLength <= 165,
      seo.metaDescriptionPresent ? 'description not 70-165 characters' : ''],
    [ai.ogTitlePresent, 'no Open Graph title'],
  ]
  const onpage = pct(onpageChecks)

  // ── Content structure. This is the category AI answer engines lean on hardest: an
  //    extractable page with real headings and real text is one they can quote.
  const altCoverage = seo.imageCount === 0 ? 1 : seo.imagesWithAlt / seo.imageCount
  const structureChecks: Check[] = [
    [seo.h1Count === 1, seo.h1Count === 0 ? 'no H1' : `${seo.h1Count} H1s instead of one`],
    [seo.headingHierarchySane, 'heading levels skip'],
    [ai.totalHeadings >= 2, 'fewer than 2 sub-headings'],
    [seo.wordCount >= 300, 'under 300 words'],
    [ai.paragraphCount >= 3, 'fewer than 3 paragraphs'],
    [altCoverage >= 0.8, 'images without alt text'],
    [seo.internalLinkCount >= 5, 'fewer than 5 internal links'],
    // Word count in the *initial* HTML, which is what a crawler without a JS engine gets.
    // Measured 2026-08-28 against stripe.com, vercel.com and nytimes.com: all three are
    // server-rendered and all three sit at 1-2% text-to-HTML, because modern frameworks
    // inline a large hydration payload. So the ratio measures framework choice, not
    // readability, and scoring on it marked three healthy sites as broken. The amount of
    // text present is the thing that actually answers the question.
    [seo.wordCount >= 150, ''],
  ]
  const structure = pct(structureChecks)

  // ── Structured data
  const schemaChecks: Check[] = [
    [seo.schemaPresent, 'no schema markup'],
    [ai.organizationSchema, 'no Organization schema'],
    [ai.articleSchema || ai.faqSchema || ai.howToSchema, 'no Article, FAQ or HowTo schema'],
    [ai.breadcrumbSchema, 'no breadcrumb schema'],
  ]
  const schema = pct(schemaChecks)

  // ── AEO: can an answer engine lift a direct answer off this page?
  const aeoChecks: Check[] = [
    [ai.faqSchema, 'no FAQ schema'],
    [ai.questionHeadings >= 1, 'no question-style headings'],
    [ai.questionHeadings >= 3, ai.questionHeadings >= 1 ? 'fewer than 3 question-style headings' : ''],
    [ai.listCount >= 2 || ai.tableCount >= 1, 'no lists or tables to quote from'],
    [ai.howToSchema || ai.articleSchema, 'no Article or HowTo schema'],
    [seo.wordCount >= 600, 'under 600 words'],
  ]
  const aeo = pct(aeoChecks)

  // ── GEO: can generative engines reach, attribute and trust the page?
  //    Only `answer` crawlers count against the score. Blocking a training crawler is an
  //    editorial choice, reported in the detail line but never scored as a fault.
  const answerBlocked = ai.robots?.blocked.some(b => b.kind === 'answer') ?? false
  // nosnippet, or max-snippet:0, means Google may show no text from this page — which is the
  // whole of being quoted by AI Overviews and AI Mode, the two surfaces that carry most brand
  // mentions. Treated as its own check because it is orthogonal to crawlability: the page is
  // fetched, indexed and rankable, and still cannot be quoted.
  const snippetSuppressed = ai.snippets.noSnippet || ai.snippets.maxSnippet === 0
  const allGeoChecks: Check[] = [
    [!answerBlocked, 'robots.txt blocks live AI crawlers'],
    [!snippetSuppressed, 'snippets are suppressed'],
    [ai.authorPresent, 'no author'],
    [ai.datePresent, 'no date'],
    [ai.sameAsPresent, 'no links to profiles that identify you'],
    [ai.organizationSchema, 'no Organization schema'],
  ]
  // robots.txt unreachable is not the same as robots.txt permissive, so that one check
  // drops out rather than being assumed either way.
  const geoChecks = ai.robots === null ? allGeoChecks.slice(1) : allGeoChecks
  const geoRaw = pct(geoChecks)
  // Same reasoning as the answer-crawler cap below, for the same reason: a page Google may not
  // quote is not GEO-ready however well attributed it is, so the score says so rather than
  // averaging it away against four signals that only matter once a quote is possible.
  // Being disallowed from live answer crawlers is not one missing signal among five — it
  // is the category failing outright, because everything else in it only matters once an
  // engine can fetch the page. A site with perfect attribution that no answer engine may
  // read is not GEO-ready, so the cap says so rather than averaging it away.
  const geo = (answerBlocked || snippetSuppressed) ? Math.min(geoRaw, 35) : geoRaw

  const trainingBlocked = ai.robots?.blocked.filter(b => b.kind === 'training') ?? []
  const answerBlockedList = ai.robots?.blocked.filter(b => b.kind === 'answer') ?? []

  const categories: ReadinessCategory[] = [
    {
      id: 'technical',
      label: 'Technical foundation',
      blurb: 'HTTPS, mobile viewport and a canonical URL — the basics every crawler checks first.',
      score: technical,
      weight: WEIGHTS.technical,
      level: levelFor(technical),
      reason: reasonFor(technicalChecks),
      detail: [
        seo.https ? 'HTTPS' : 'no HTTPS',
        seo.viewportPresent ? 'mobile viewport set' : 'no mobile viewport',
        seo.canonicalPresent ? 'canonical tag present' : 'no canonical tag',
      ].join(', '),
    },
    {
      id: 'onpage',
      label: 'On-page signals',
      blurb: 'The title and description that decide how you appear in a result or a citation.',
      score: onpage,
      weight: WEIGHTS.onpage,
      level: levelFor(onpage),
      reason: reasonFor(onpageChecks),
      detail: seo.titlePresent
        ? `Title ${seo.titleLength} characters${seo.titleGeneric ? ' (generic)' : ''}, ` +
          (seo.metaDescriptionPresent
            ? `meta description ${seo.metaDescriptionLength} characters`
            : 'no meta description')
        : 'No page title found',
    },
    {
      id: 'structure',
      label: 'Content & extractability',
      blurb: 'Whether an AI crawler that does not run JavaScript can actually read your content.',
      score: structure,
      weight: WEIGHTS.structure,
      level: levelFor(structure),
      reason: reasonFor(structureChecks),
      detail:
        `${seo.wordCount.toLocaleString()} words readable without JavaScript, ` +
        `${seo.h1Count} H1, ${ai.totalHeadings} sub-headings`,
    },
    {
      id: 'schema',
      label: 'Structured data',
      blurb: 'Schema markup is how you tell an engine what you are, rather than hoping it guesses.',
      score: schema,
      weight: WEIGHTS.schema,
      level: levelFor(schema),
      reason: reasonFor(schemaChecks),
      detail: seo.schemaPresent
        ? `Found: ${seo.schemaTypes.slice(0, 6).join(', ') || 'unnamed types'}`
        : 'No schema markup found',
    },
    {
      id: 'aeo',
      label: 'AEO readiness',
      blurb: 'Answer engines quote pages that answer a question directly. This is whether yours does.',
      score: aeo,
      weight: WEIGHTS.aeo,
      level: levelFor(aeo),
      reason: reasonFor(aeoChecks),
      detail:
        `${ai.questionHeadings} question-style heading${ai.questionHeadings === 1 ? '' : 's'}, ` +
        `${ai.faqSchema ? 'FAQ schema present' : 'no FAQ schema'}, ` +
        `${ai.listCount} list${ai.listCount === 1 ? '' : 's'}`,
    },
    {
      id: 'geo',
      label: 'GEO readiness',
      blurb: 'Whether generative engines can reach your pages, and know who is behind them.',
      score: geo,
      weight: WEIGHTS.geo,
      level: levelFor(geo),
      reason: reasonFor(geoChecks,
        geo < geoRaw ? ' Held at 35, because the rest only matters once an engine can read and quote the page.' : ''),
      detail:
        ai.robots === null
          ? 'robots.txt could not be read — crawler access not assessed. ' +
            `${ai.authorPresent ? 'Author present' : 'No author attribution'}, ` +
            `${ai.datePresent ? 'dates present' : 'no dates'}`
          : answerBlockedList.length
            ? `Blocked from live answers: ${answerBlockedList.map(b => b.label).join(', ')}`
            : `Live answer crawlers allowed` +
              (trainingBlocked.length
                ? `; training crawlers blocked by choice: ${trainingBlocked.map(b => b.label).join(', ')}`
                : '') +
              `. ${ai.authorPresent ? 'Author present' : 'No author attribution'}` +
              // Stated in the detail line and not only in the findings, because it is the one
              // signal here that can be true on an otherwise flawless page.
              (ai.snippets.noSnippet
                ? '. nosnippet set — Google may show no text from this page'
                : ai.snippets.maxSnippet === 0
                  ? '. max-snippet:0 set — equivalent to nosnippet'
                  : ai.snippets.maxSnippet !== null
                    ? `. max-snippet capped at ${ai.snippets.maxSnippet} characters`
                    : ''),
    },
  ]

  const measured = categories.filter(c => c.score !== null)
  const weightSum = measured.reduce((a, c) => a + c.weight, 0)
  const score = weightSum === 0
    ? 0
    : Math.round(measured.reduce((a, c) => a + (c.score as number) * c.weight, 0) / weightSum)

  return { score, categories }
}

// ─── Actions ──────────────────────────────────────────────────────────────────

/** The findings that need only robots.txt, so they still hold when the page was not readable. */
function robotsActions(robots: RobotsVerdict | null): ReadinessAction[] {
  const actions: ReadinessAction[] = []
  const answerBlocked = robots?.blocked.filter(b => b.kind === 'answer') ?? []
  if (answerBlocked.length) {
    actions.push({
      category: 'GEO', severity: 'critical', title: 'Blocked from live AI answers',
      detail: `Your robots.txt disallows ${answerBlocked.map(b => b.label).join(', ')} from the whole site. These fetch pages live to answer questions, so your content cannot appear in those answers.`,
      fix: 'If that block was not deliberate, remove those User-agent rules from robots.txt. Blocking training crawlers is a separate decision and does not affect live answers.',
    })
  }
  if (robots?.blocksEveryone) {
    actions.push({
      category: 'Technical', severity: 'critical', title: 'robots.txt blocks all crawlers',
      detail: 'Your robots.txt has "User-agent: * / Disallow: /", which asks every well-behaved crawler to stay out of the entire site.',
      fix: 'This is usually a staging configuration that shipped by accident. Remove the blanket disallow unless the site is genuinely meant to be unlisted.',
    })
  }
  return actions
}

/**
 * The fixes, ordered worst-first.
 *
 * Reuses the SEO findings the Client Finder engine already produces rather than restating
 * them — one description of "no meta description" in the codebase, not two — and adds the
 * AI-search-specific ones that engine has no reason to look for.
 */
function buildActions(seoFindings: SEOFinding[], ai: AiSignals): ReadinessAction[] {
  const actions: ReadinessAction[] = seoFindings.map(f => ({
    category: f.category,
    severity: f.severity,
    title: f.title,
    detail: f.description,
    fix: f.recommendation,
  }))

  const add = (
    category: string, severity: ReadinessAction['severity'],
    title: string, detail: string, fix: string
  ) => actions.push({ category, severity, title, detail, fix })

  actions.push(...robotsActions(ai.robots))

  // Critical for the same reason the crawler block is: it is not a weak signal, it is the page
  // being unquotable. And it is the likeliest finding here to surprise someone, because the
  // page is crawled, indexed and ranking normally — nothing else looks wrong.
  if (ai.snippets.noSnippet || ai.snippets.maxSnippet === 0) {
    const which = ai.snippets.noSnippet ? 'nosnippet' : 'max-snippet:0'
    add('GEO', 'critical', `Snippets suppressed (${which})`,
      `A robots meta tag on this page sets ${which}, which tells Google it may show no text from the page. AI Overviews and AI Mode are Search features built on what Google may quote, so this keeps the page out of them even though it stays crawlable, indexed and rankable. Note this is the control that governs AI Overviews — Google-Extended does not.`,
      `Remove ${which} from the robots or googlebot meta tag if you want the page quotable. If it was added to stop a specific passage being lifted, use data-nosnippet on that element instead of suppressing the whole page.`)
  } else if (ai.snippets.maxSnippet !== null && ai.snippets.maxSnippet < 160) {
    add('GEO', 'medium', `max-snippet capped at ${ai.snippets.maxSnippet} characters`,
      `The page limits Google to ${ai.snippets.maxSnippet} characters of snippet. An answer engine has to assemble a quote from that budget, which is short for a useful answer.`,
      'Raise the cap, or use max-snippet:-1 for no limit, unless the restriction is deliberate.')
  }

  if (ai.snippets.dataNoSnippetCount > 0 && !ai.snippets.noSnippet) {
    add('GEO', 'low', `${ai.snippets.dataNoSnippetCount} data-nosnippet ${ai.snippets.dataNoSnippetCount === 1 ? 'element' : 'elements'}`,
      'Parts of the page are marked data-nosnippet, so Google will not quote those passages. That is often intentional — prices, bylines, boilerplate — and is only a problem if it covers the substance.',
      'Check that the marked elements are not the answers you want quoted.')
  }

  if (!ai.faqSchema) {
    add('AEO', 'high', 'No FAQ schema',
      'The page has no FAQPage or QAPage markup. Answer engines use it to lift a question and its answer as a unit.',
      'Add FAQPage JSON-LD covering the questions customers actually ask you. Mark up questions already answered on the page rather than inventing new ones.')
  }

  if (ai.questionHeadings === 0 && ai.totalHeadings > 0) {
    add('AEO', 'medium', 'No question-style headings',
      `None of the ${ai.totalHeadings} sub-headings are phrased as a question. AI answers are assembled from content that matches how people ask.`,
      'Rewrite two or three headings into the question a reader would type, and answer each one in the first sentence beneath it.')
  }

  if (!ai.authorPresent) {
    add('GEO', 'medium', 'No author attribution',
      'No author is declared in the markup. Generative engines weigh who is behind a claim when deciding what to cite.',
      'Add an author to your schema markup and a visible byline on content pages.')
  }

  if (!ai.datePresent) {
    add('GEO', 'low', 'No published or modified date',
      'No date is exposed in the markup. Freshness is one of the few signals an engine can check cheaply.',
      'Expose datePublished and dateModified in your schema, and show a last-updated date on the page.')
  }

  if (!ai.sameAsPresent && ai.organizationSchema) {
    add('GEO', 'low', 'No sameAs entity links',
      'Your Organization markup does not link out to profiles that identify you elsewhere.',
      'Add a sameAs array pointing at your LinkedIn, Crunchbase, Wikipedia or other canonical profiles, so engines can resolve you to a known entity.')
  }

  if (!ai.llmsTxt) {
    add('GEO', 'low', 'No llms.txt',
      'No /llms.txt was found. It is an emerging convention, not a ranking factor, for telling AI agents which pages matter and how to use them.',
      'Optional, and cheap: publish an llms.txt listing your key pages. Treat it as an early bet rather than a requirement.')
  }

  const order = { critical: 0, high: 1, medium: 2, low: 3 } as const
  return actions.sort((a, b) => order[a.severity] - order[b.severity])
}

// ─── Entry point ──────────────────────────────────────────────────────────────

/** The address itself does not work: a typo, a dead domain, a refused connection. */
export class ReadinessFetchError extends Error {}

function unanalyzedMessage(reason: UnanalyzedReason, status?: number): string {
  switch (reason) {
    case 'bot-check': return 'The site served a bot check instead of the page.'
    case 'blocked': return `The site refused our request (HTTP ${status}), which usually means it blocks automated visitors.`
    case 'timeout': return 'The site did not respond in time.'
    case 'http-error': return `The page returned an error (HTTP ${status}).`
    case 'not-html': return 'That address is not a web page, so there is nothing for this audit to read.'
    case 'empty': return 'The site returned an empty page.'
    case 'truncated': return 'Only part of the page reached us, so a score would describe a fragment of it.'
    case 'js-shell': return 'The page is almost empty until JavaScript runs, and this audit does not run it.'
  }
}

/** Refusals, as opposed to a page that is broken or missing. */
const REFUSED = new Set([401, 403, 407, 429, 451, 503, 999])

function reasonForFailure({ reason, status }: FetchFailure): UnanalyzedReason | null {
  if (reason === 'unreachable') return null
  if (reason === 'http-error') return REFUSED.has(status ?? 0) ? 'blocked' : 'http-error'
  // AWS WAF answers 202 with no body and keeps the challenge in a header.
  if (reason === 'empty' && status === 202) return 'bot-check'
  return reason
}

/** Why a page that did arrive still cannot be scored, or null when it can. */
function reasonForPage(
  page: { html: string; status: number; truncated: boolean }, words: number, scripts: number,
): UnanalyzedReason | null {
  if (isBotCheck(page, words)) return 'bot-check'
  if (page.truncated) return 'truncated'
  // Keyed on how much text is in the initial HTML, not on the text-to-HTML ratio. A low ratio
  // is normal for any server-rendered site that inlines a hydration payload: it fired on
  // stripe.com, vercel.com and nytimes.com, which all render their content server-side.
  if (bodyState(page) === 'script' || (words < 150 && scripts > 5)) return 'js-shell'
  if (words === 0) return 'empty'
  return null
}

/**
 * Run the whole audit for one URL.
 *
 * A page that could not be fully read gets a report with no score and a reason. Throws
 * ReadinessFetchError only when there is no working address to report on.
 */
export async function auditReadiness(rawUrl: string): Promise<ReadinessReport> {
  let failure: FetchFailure = { reason: 'unreachable' }
  const res = await fetchGuarded(rawUrl, {
    requireHtml: true,
    maxBytes: PAGE_MAX_BYTES,
    onFailure: f => { failure = f },
  })
  const page = res && { html: res.body, finalUrl: res.finalUrl, status: res.status, truncated: res.truncated }
  const failed = page ? null : reasonForFailure(failure)
  if (!page && !failed) {
    throw new ReadinessFetchError(
      'We could not load that page. Check the address is public and reachable, then try again.'
    )
  }

  const finalUrl = page?.finalUrl ?? rawUrl
  const { origin, hostname } = new URL(finalUrl)
  // Both side files in parallel: they are independent and each has its own timeout.
  const [robotsTxt, llmsTxt] = await Promise.all([
    fetchSideFile(origin, '/robots.txt'),
    fetchSideFile(origin, '/llms.txt'),
  ])
  const robots = robotsTxt === null ? null : parseRobots(robotsTxt)
  const common = {
    url: rawUrl, finalUrl, authority: linkAuthority(hostname), measuredAt: new Date().toISOString(),
  }

  const noScore = (reason: UnanalyzedReason, extra: ReadinessAction[] = []): ReadinessReport => {
    const labels = (kind: 'answer' | 'training') =>
      (robots?.blocked ?? []).filter(b => b.kind === kind).map(b => b.label)
    return {
      ...common,
      score: null,
      level: 'unknown',
      categories: [],
      actions: [...robotsActions(robots), ...extra],
      limits: [
        'The page itself was not assessed, so there is no readiness score.',
        robots
          ? 'Only robots.txt was read. It says which crawlers are asked to stay out, not which ones the site turns away by other means.'
          : 'The site\'s robots.txt could not be read either, so AI crawler access was not assessed.',
      ],
      unanalyzed: {
        reason,
        message: unanalyzedMessage(reason, failure.status),
        crawlers: robots && { answer: labels('answer'), training: labels('training') },
      },
    }
  }

  if (!page) return noScore(failed!)

  const { findings, signals } = analyzeHomepage(page.html, page.finalUrl)
  const ai = parseAiSignals(page.html, robots, llmsTxt !== null)

  // Nothing below may be scored from a page we did not really read: every number would
  // describe the bot check, the fragment or the empty shell instead of the site.
  const unread = reasonForPage(page, signals.wordCount, ai.scriptCount)
  if (unread) {
    return noScore(unread, unread !== 'js-shell' ? [] : [{
      category: 'GEO', severity: 'critical', title: 'Content may not be visible without JavaScript',
      detail: `Only ${signals.wordCount} word${signals.wordCount === 1 ? ' is' : 's are'} present in the HTML before scripts run. Most AI crawlers do not run JavaScript, so they would see close to an empty page.`,
      fix: 'Server-render or pre-render the main content so it is present in the initial HTML response.',
    }])
  }

  const { score, categories } = scoreReadiness(signals, ai)

  const limits = [
    'This audit reads one page — the URL you gave us — not your whole site.',
    'Every check is measured on that page. Nothing here is estimated.',
    // Declared rather than left silent: a header-only nosnippet would otherwise read as a pass
    // on the check that decides whether AI Overviews can quote the page at all.
    'Snippet directives are read from the page\'s meta tags. An X-Robots-Tag sent as an HTTP header is not visible to this audit.',
  ]
  if (robotsTxt === null) {
    limits.push('Your robots.txt could not be read, so AI crawler access was not assessed.')
  }

  return {
    ...common,
    score,
    level: levelFor(score),
    categories,
    actions: buildActions(findings, ai),
    limits,
  }
}
