'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { exportAiVisibilityPDF } from '@/lib/export'
import {
  emptyReason, gapRemainder, gapReport, gapSentence, nobodyInstead, queriesPhrase, rankLabel, surfacesText,
  type DomainCount, type PromptSource, type QueryRead,
} from '@/lib/ai-visibility-gap'
import type { PromptOutcome } from '@/lib/ai-visibility'
import { toHost } from '@/lib/ai-presence/derive'
import { ALL_TOOLS } from '@/lib/tools'

type SurfaceTotals = { mentions: number; cited: number; answers: number; failed: number }

export type RunResult = {
  id: string
  brand: string
  domain: string | null
  promptSource: PromptSource
  promptsRun: number
  totalMentions: number
  totalCitations: number
  totals: { aiOverview: SurfaceTotals; aiMode: SurfaceTotals }
  outcomes: PromptOutcome[]
}

const FIRST_ROWS = 10

const CARD = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900'
const HEADING = 'm-0 text-base font-bold text-slate-900 dark:text-slate-100'
const MUTED = 'text-slate-500 dark:text-slate-400'
const LINK = 'font-semibold text-blue-600 hover:underline dark:text-blue-400'

const toolHref = (id: string) => ALL_TOOLS.find(t => t.id === id)?.href ?? '/dashboard'

export function Results({ result }: { result: RunResult }) {
  const top = useRef<HTMLDivElement>(null)
  const [onlyLosing, setOnlyLosing] = useState(false)
  const [allRows, setAllRows] = useState(false)
  const [ranks, setRanks] = useState<Record<string, number>>({})

  // Past runs are opened from the bottom of the page, so bring the answer into view.
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }) }, [result.id])

  useEffect(() => {
    if (result.promptSource !== 'search-console') return
    let current = true
    fetch(`/api/tools/ai-visibility/ranks?id=${encodeURIComponent(result.id)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (current && d?.ranks) setRanks(d.ranks) })
      .catch(() => {})
    return () => { current = false }
  }, [result.id, result.promptSource])

  const g = gapReport(result.outcomes, result.domain)
  const empty = emptyReason(g)
  const remainder = gapRemainder(g)
  const failed = result.totals.aiOverview.failed + result.totals.aiMode.failed
  const nobody = nobodyInstead(g)
  const matching = onlyLosing ? g.queries.filter(q => q.losing) : g.queries
  const rows = allRows ? matching : matching.slice(0, FIRST_ROWS)

  return (
    <div id="aiv-results" ref={top} className="scroll-mt-20 space-y-4">
      <p className={`m-0 text-xs ${MUTED}`}>
        Brand <b className="text-slate-800 dark:text-slate-200">{result.brand}</b>
        {result.domain && <> &middot; <b className="break-all text-slate-800 dark:text-slate-200">{toHost(result.domain)}</b></>}
        {' '}&middot; {g.total} queries checked on Google AI Overviews and AI Mode
      </p>

      {empty ? (
        <section className={CARD}>
          <h2 className={HEADING}>{empty.title}</h2>
          <p className={`m-0 mt-2 text-sm ${MUTED}`}>{empty.body}</p>
        </section>
      ) : (
        <>
          <section className={`${CARD} sm:p-6`}>
            <p className="m-0 max-w-3xl text-lg font-bold leading-snug text-slate-900 dark:text-slate-100 sm:text-xl">
              {gapSentence(g, result.promptSource)}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Tile value={g.named} of={g.total} label="Named" />
              <Tile value={g.cited} of={g.total} label="Cited" />
              <Tile value={g.losing} label={`${g.losing === 1 ? 'Query' : 'Queries'} a competitor won`} warn={g.losing > 0} />
            </div>
            {remainder && <p className={`m-0 mt-3 text-xs ${MUTED}`}>{remainder}</p>}
          </section>

          <section className={CARD}>
            <h2 className={HEADING}>Who&rsquo;s named instead of you</h2>
            {g.losing > 0 ? (
              <>
                <p className={`m-0 mb-4 mt-1 text-xs ${MUTED}`}>
                  Who Google cited in the {g.losing === 1 ? '1 query' : `${g.losing} queries`} where you were
                  neither named nor cited.{g.losing > 1 && ' One query can have more than one winner.'} {PLATFORMS}
                </p>
                <DomainList domains={g.competitors} tone="bg-gradient-to-r from-brand-600 to-cyan-400"
                  count={n => `won ${n} of your queries`} />
              </>
            ) : nobody.win ? (
              <p className="m-0 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
                {nobody.text}
              </p>
            ) : (
              <p className={`m-0 mt-2 text-sm ${MUTED}`}>{nobody.text}</p>
            )}
            {g.hasUnknownSources && (
              <p className="m-0 mt-3 text-[11px] text-amber-700 dark:text-amber-400">
                Some sources in this older scan were saved without their real address, so they are
                missing here. Run a new scan for the full list.
              </p>
            )}
          </section>

          <section className={CARD}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className={HEADING}>Your fix list</h2>
              <div className="flex flex-wrap gap-2">
                <Pill on={!onlyLosing} onClick={() => setOnlyLosing(false)}>All {g.total}</Pill>
                <Pill on={onlyLosing} onClick={() => setOnlyLosing(true)}>Only queries I&rsquo;m losing</Pill>
              </div>
            </div>
            {rows.length === 0 ? (
              <p className={`m-0 text-sm ${MUTED}`}>You aren&rsquo;t losing any of these queries to a competitor.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className={`border-b-2 border-slate-200 text-left text-[11px] uppercase tracking-wide dark:border-slate-700 ${MUTED}`}>
                      {['Query', 'Your Google rank', 'Named', 'Cited', 'Named instead', 'Surface'].map(h => (
                        <th key={h} className="whitespace-nowrap py-2.5 pr-4 font-bold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((q, i) => (
                      <tr key={i} data-query className="border-b border-slate-100 dark:border-slate-800">
                        <td className="py-2.5 pr-4 font-semibold text-slate-800 dark:text-slate-200">{q.query}</td>
                        <td className={`py-2.5 pr-4 tabular-nums ${MUTED}`}>{rankLabel(q.query, result.promptSource, ranks)}</td>
                        <AnswerCells q={q} />
                        <td className={`py-2.5 text-xs ${MUTED}`}>{surfacesText(q)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {matching.length > FIRST_ROWS && (
              <p className={`m-0 mt-3 text-xs ${MUTED}`}>
                Showing {rows.length} of {matching.length} queries.{' '}
                <button onClick={() => setAllRows(v => !v)} className={LINK}>{allRows ? 'Show fewer' : 'View all'}</button>
              </p>
            )}
            <p className="m-0 mt-2 text-[11px] text-slate-400 dark:text-slate-500">{RANK_NOTE[result.promptSource]}</p>
          </section>

          {g.alongside.length > 0 && (
            <section className={CARD}>
              <h2 className={HEADING}>Who else Google cites for your topics</h2>
              <p className={`m-0 mb-4 mt-1 text-xs ${MUTED}`}>
                Other sources in answers where you appear too. These are not queries you lost. {PLATFORMS}
              </p>
              <DomainList domains={g.alongside} tone="bg-slate-300 dark:bg-slate-600"
                count={n => `cited alongside you in ${n} of your queries`} />
            </section>
          )}

          <div className={`px-1 pt-1 text-xs ${MUTED}`}>
            <div className="flex flex-wrap items-baseline gap-x-7 gap-y-1">
              <Count n={result.totalMentions}>total mentions</Count>
              <Count n={result.totalCitations}>times cited</Count>
              <Count n={result.promptsRun}>prompts checked</Count>
            </div>
            <p className="m-0 mt-1">
              Counted across the {queriesPhrase(result.promptsRun, result.promptSource)}, on Google AI Overviews and AI Mode.
              {failed > 0 && ` ${failed} of ${result.promptsRun * 2} lookups did not complete and are marked “not checked”.`}
            </p>
          </div>
        </>
      )}

      <ScopeNote />

      {!empty && (
        <div>
          <div className="flex flex-wrap gap-3">
            <Link href={toolHref('optimizer')} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white no-underline hover:bg-blue-700">
              Fix these gaps
            </Link>
            <button
              onClick={() => exportAiVisibilityPDF({ ...result, ranks })}
              className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-transparent dark:text-slate-100 dark:hover:bg-slate-800"
            >
              Export client report
            </button>
          </div>
          <p className={`m-0 mt-2 text-xs ${MUTED}`}>
            Opens Content Optimizer. You can also{' '}
            <Link href={toolHref('seo-audit')} className={LINK}>check the page&rsquo;s schema</Link> or{' '}
            <Link href={toolHref('citation')} className={LINK}>plan how to get cited</Link>.
          </p>
        </div>
      )}
    </div>
  )
}

export function ScopeNote() {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
      <b className="text-slate-800 dark:text-slate-200">Every number here is read from a real AI answer.</b>{' '}
      We measure Google&rsquo;s AI answers precisely, the surface that drives the most search traffic.
      Nothing is predicted or modelled. ChatGPT, Gemini and Perplexity are a separate surface we
      don&rsquo;t guess at, and aren&rsquo;t included yet.{' '}
      <Link href="/tools/ai-search-readiness#why-no-score" target="_blank" className={LINK}>Why some sites can&rsquo;t be scanned</Link>
    </div>
  )
}

const RANK_NOTE: Record<PromptSource, string> = {
  'search-console': 'Google rank is your average position in Search Console over the 90 days before this scan.',
  'ranked-keywords': 'These queries were chosen because the site ranked in Google’s top 10 for them. The exact position is not stored.',
  keywords: 'These queries came from a topic, not from this site’s rankings, so no Google rank is recorded.',
}

const PLATFORMS = 'General platforms such as Wikipedia, Reddit and YouTube are left out.'

function DomainList({ domains, tone, count }: { domains: DomainCount[]; tone: string; count: (n: number) => string }) {
  const [all, setAll] = useState(false)
  return (
    <>
      <ol className="m-0 list-none space-y-3 p-0 sm:space-y-2.5">
        {(all ? domains : domains.slice(0, FIRST_ROWS)).map(d => (
          <li key={d.domain} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm sm:flex-nowrap">
            <span className="min-w-0 flex-1 truncate font-semibold text-slate-800 dark:text-slate-200 sm:w-60 sm:flex-none" title={d.domain}>{d.domain}</span>
            <span className="order-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 sm:order-none sm:w-auto sm:flex-1">
              <span className={`block h-full rounded-full ${tone}`} style={{ width: `${(d.queries / domains[0].queries) * 100}%` }} />
            </span>
            <span className={`w-full shrink-0 text-xs tabular-nums sm:w-60 sm:text-right ${MUTED}`}>{count(d.queries)}</span>
          </li>
        ))}
      </ol>
      {domains.length > FIRST_ROWS && (
        <button onClick={() => setAll(v => !v)} className={`mt-3 text-xs ${LINK}`}>
          {all ? 'Show fewer' : `View all ${domains.length}`}
        </button>
      )}
    </>
  )
}

function Tile({ value, of, label, warn = false }: { value: number; of?: number; label: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl border px-4 py-3.5 ${warn
      ? 'border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950'
      : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'}`}>
      <div className={`text-3xl font-black leading-none tabular-nums ${warn ? 'text-orange-700 dark:text-orange-300' : 'text-slate-900 dark:text-slate-100'}`}>
        {value}{of !== undefined && <span className="text-lg text-slate-400 dark:text-slate-500">/{of}</span>}
      </div>
      <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">{label}</div>
    </div>
  )
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on
      ? 'border-blue-600 bg-blue-600 text-white'
      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
      {children}
    </button>
  )
}

/** A failed lookup and a missing AI answer each say so, rather than reading as two "No"s. */
function AnswerCells({ q }: { q: QueryRead }) {
  if (q.state !== 'answered') {
    return (
      <td colSpan={3} className={`py-2.5 pr-4 text-xs ${q.state === 'unchecked' ? 'font-semibold text-amber-600 dark:text-amber-400' : MUTED}`}>
        {q.state === 'unchecked' ? 'Not checked' : 'No AI answer'}
      </td>
    )
  }
  const more = q.instead.length - 2
  return (
    <>
      <td className="py-2.5 pr-4"><YesNo yes={q.named} /></td>
      <td className="py-2.5 pr-4"><YesNo yes={q.cited} /></td>
      <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300" title={q.instead.join(', ')}>
        {q.cited ? <span className="font-semibold text-emerald-700 dark:text-emerald-400">You were cited</span>
          : q.named ? <span className="font-semibold text-emerald-700 dark:text-emerald-400">You were named</span>
          : q.instead.slice(0, 2).join(', ') || '—'}
        {more > 0 && <span className={MUTED}> +{more} more</span>}
      </td>
    </>
  )
}

function YesNo({ yes }: { yes: boolean }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${yes
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>{yes ? 'Yes' : 'No'}</span>
  )
}

function Count({ n, children }: { n: number; children: React.ReactNode }) {
  return <span><b className="text-base text-slate-800 dark:text-slate-200">{n.toLocaleString()}</b> {children}</span>
}
