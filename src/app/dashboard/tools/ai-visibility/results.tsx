'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { exportAiVisibilityPDF } from '@/lib/export'
import {
  gapRemainder, gapReport, gapSentence, queriesPhrase, rankLabel,
  type PromptSource, type SurfaceRead,
} from '@/lib/ai-visibility-gap'
import type { PromptOutcome } from '@/lib/ai-visibility'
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

const TOP_COMPETITORS = 10

const FIXES = [
  { id: 'optimizer', what: 'Content', why: 'Answer the query more directly and completely than the page Google cites.' },
  { id: 'seo-audit', what: 'Schema', why: 'Check the page’s structured data, so Google can tell what it is about.' },
  { id: 'citation', what: 'AEO', why: 'Get a plan for earning citations in AI answers.' },
]

export function Results({ result }: { result: RunResult }) {
  const top = useRef<HTMLDivElement>(null)
  const [onlyLosing, setOnlyLosing] = useState(false)
  const [allCompetitors, setAllCompetitors] = useState(false)
  const [ranks, setRanks] = useState<Record<string, number>>({})

  // The form sits above, so bring the answer into view when a run finishes or is opened.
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
  const remainder = gapRemainder(g)
  const competitors = allCompetitors ? g.competitors : g.competitors.slice(0, TOP_COMPETITORS)
  const rows = onlyLosing ? g.queries.filter(q => q.losing) : g.queries

  return (
    <div id="aiv-results" ref={top} className="scroll-mt-20 space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="m-0 text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
          {gapSentence(g, result.promptSource)}
        </p>
        <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
          <Chip value={`${g.named}/${g.total}`} label="Named" />
          <Chip value={`${g.cited}/${g.total}`} label="Cited" />
          <Chip value={String(g.losing)} label={g.losing === 1 ? 'Query losing' : 'Queries losing'} bad={g.losing > 0} />
        </div>
        {remainder && <p className="m-0 mt-3 text-xs text-slate-500">{remainder}</p>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-800">Who&rsquo;s named instead of you</h2>
        <p className="mt-1 text-xs text-slate-500">
          Sites Google&rsquo;s AI answers cite on the queries you&rsquo;re losing, and how many each one wins.
          General platforms such as Wikipedia, Reddit and YouTube are left out.
        </p>
        {competitors.length === 0 ? (
          <p className="m-0 mt-3 text-sm text-slate-600">No competitor is winning a query you are missing from.</p>
        ) : (
          <ol className="m-0 mt-3 list-none space-y-1.5 p-0">
            {competitors.map((c, i) => (
              <li key={c.domain} className="flex items-center gap-3 text-sm">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-slate-400">{i + 1}</span>
                <span className="w-32 shrink-0 truncate font-semibold text-slate-800 sm:w-60" title={c.domain}>{c.domain}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full bg-red-400" style={{ width: `${(c.won / g.losing) * 100}%` }} />
                </span>
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-slate-600">
                  {c.won} {c.won === 1 ? 'query' : 'queries'}
                </span>
              </li>
            ))}
          </ol>
        )}
        {g.competitors.length > TOP_COMPETITORS && (
          <button onClick={() => setAllCompetitors(v => !v)} className="mt-3 text-xs font-semibold text-blue-600 hover:underline">
            {allCompetitors ? 'Show fewer' : `Show all ${g.competitors.length}`}
          </button>
        )}
        {g.hasUnknownSources && (
          <p className="m-0 mt-3 text-[11px] text-amber-700">
            Some sources in this older scan were saved without their real address, so they are
            missing here. Run a new scan for the full list.
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Fix list</h2>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
            <input type="checkbox" checked={onlyLosing} onChange={e => setOnlyLosing(e.target.checked)} />
            Only queries I&rsquo;m losing ({g.losing})
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="m-0 mt-3 text-sm text-slate-600">You aren&rsquo;t losing any of these queries to a competitor.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="pb-2 font-bold">Query</th>
                  <th className="pb-2 font-bold">Google rank</th>
                  <th className="pb-2 font-bold">Surface</th>
                  <th className="pb-2 font-bold">Named</th>
                  <th className="pb-2 font-bold">Cited</th>
                  <th className="pb-2 font-bold">Competitor cited instead</th>
                </tr>
              </thead>
              {rows.map((q, i) => (
                <tbody key={i} data-query className="border-t border-slate-100">
                  {q.surfaces.map((s, j) => (
                    <tr key={s.label}>
                      {j === 0 && (
                        <>
                          <td rowSpan={2} className="py-2 pr-3 align-top text-slate-800">
                            {q.query}
                            {q.losing && <span className="ml-2 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">Losing</span>}
                          </td>
                          <td rowSpan={2} className="py-2 pr-3 align-top tabular-nums text-slate-600">
                            {rankLabel(q.query, result.promptSource, ranks)}
                          </td>
                        </>
                      )}
                      <td className="py-1.5 pr-3 text-xs text-slate-500">{s.label}</td>
                      <SurfaceCells s={s} />
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
        <p className="m-0 mt-3 text-[11px] text-slate-400">{RANK_NOTE[result.promptSource]}</p>
      </section>

      <section className="rounded-2xl border border-blue-200 bg-blue-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">Fix these gaps</h2>
          <button
            onClick={() => exportAiVisibilityPDF({ ...result, ranks })}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Export client report
          </button>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {FIXES.map(f => {
            const tool = ALL_TOOLS.find(t => t.id === f.id)
            return tool && (
              <Link key={f.id} href={tool.href} className="rounded-xl border border-slate-200 bg-white p-4 no-underline hover:border-blue-400">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">{f.what}</span>
                <span className="mt-0.5 block text-sm font-bold text-blue-700">{tool.label} &rarr;</span>
                <span className="mt-1 block text-xs text-slate-600">{f.why}</span>
              </Link>
            )
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs text-slate-500">
          <span><b className="text-slate-800">{result.totalMentions.toLocaleString()}</b> total mentions</span>
          <span><b className="text-slate-800">{result.totalCitations.toLocaleString()}</b> times cited</span>
          <span><b className="text-slate-800">{result.promptsRun.toLocaleString()}</b> queries checked</span>
        </div>
        <p className="m-0 mt-1 text-[11px] text-slate-400">
          Across the {queriesPhrase(result.promptsRun, result.promptSource)}, on Google AI Overviews and AI Mode.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[420px] text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-400">
                <th className="pb-2 text-left font-bold">Surface</th>
                <th className="pb-2 text-right font-bold">AI answers found</th>
                <th className="pb-2 text-right font-bold">Mentions</th>
                <th className="pb-2 text-right font-bold">Cited</th>
                <th className="pb-2 text-right font-bold">Not checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <SurfaceRow label="AI Overviews" t={result.totals.aiOverview} of={result.promptsRun} />
              <SurfaceRow label="AI Mode" t={result.totals.aiMode} of={result.promptsRun} />
            </tbody>
          </table>
        </div>
        <p className="m-0 mt-3 text-[11px] text-slate-400">
          &ldquo;AI answers found&rdquo; counts queries where Google produced an AI answer at all. No AI
          answer is a real result. &ldquo;Not checked&rdquo; means the lookup itself did not complete.
        </p>
      </section>
    </div>
  )
}

const RANK_NOTE: Record<PromptSource, string> = {
  'search-console': 'Google rank is your average position in Search Console over the 90 days before this scan.',
  'ranked-keywords': 'These queries were chosen because the site ranked in Google’s top 10 for them. The exact position is not stored.',
  keywords: 'These queries came from a topic, not from this site’s rankings, so no Google rank is recorded.',
}

function Chip({ value, label, bad = false }: { value: string; label: string; bad?: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-3 sm:px-4 ${bad ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
      <div className={`text-2xl font-black tabular-nums sm:text-3xl ${bad ? 'text-red-700' : 'text-slate-900'}`}>{value}</div>
      <div className="text-xs font-semibold text-slate-600">{label}</div>
    </div>
  )
}

/** A failed lookup and a missing AI answer each say so, rather than reading as two "No"s. */
function SurfaceCells({ s }: { s: SurfaceRead }) {
  if (s.state !== 'answered') {
    return (
      <td colSpan={3} className={`py-1.5 text-xs ${s.state === 'unchecked' ? 'font-semibold text-amber-600' : 'text-slate-400'}`}>
        {s.state === 'unchecked' ? 'Not checked' : 'No AI answer'}
      </td>
    )
  }
  const more = s.citedInstead.length - 2
  return (
    <>
      <td className="py-1.5 pr-3 text-xs"><YesNo yes={s.mentions > 0} /></td>
      <td className="py-1.5 pr-3 text-xs"><YesNo yes={s.cited} /></td>
      <td className="py-1.5 text-xs text-slate-600" title={s.citedInstead.join(', ')}>
        {s.citedInstead.length ? s.citedInstead.slice(0, 2).join(', ') : <span className="text-slate-300">—</span>}
        {more > 0 && <span className="text-slate-400"> +{more} more</span>}
      </td>
    </>
  )
}

function YesNo({ yes }: { yes: boolean }) {
  return yes ? <span className="font-bold text-emerald-700">Yes</span> : <span className="font-semibold text-red-600">No</span>
}

function SurfaceRow({ label, t, of }: { label: string; t: SurfaceTotals; of: number }) {
  return (
    <tr>
      <td className="py-2 font-semibold text-slate-700">{label}</td>
      <td className="py-2 text-right tabular-nums text-slate-600">{t.answers} of {of}</td>
      <td className="py-2 text-right tabular-nums text-slate-600">{t.mentions}</td>
      <td className="py-2 text-right tabular-nums text-slate-600">{t.cited}</td>
      <td className={`py-2 text-right tabular-nums ${t.failed > 0 ? 'font-semibold text-amber-600' : 'text-slate-300'}`}>{t.failed}</td>
    </tr>
  )
}
