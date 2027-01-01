'use client'

import { useState, useEffect, useCallback } from 'react'
import { LockedState } from '@/components/ui'
import type { PromptOutcome } from '@/lib/ai-visibility'
import AiPresencePanel from './presence'
import { Results, type RunResult } from './results'

type Outcome = PromptOutcome
type SurfaceTotals = RunResult['totals']['aiMode']

type PastRun = {
  id: string
  brand: string
  promptSource: string
  promptCount: number
  totalMentions: number
  totalCitations: number
  createdAt: string
}

/** Matches MAX_PROMPTS_PER_BATCH on the batch route. */
const BATCH = 5

export default function AiVisibilityPage() {
  const [brand, setBrand] = useState('')
  const [domain, setDomain] = useState('')
  const [seed, setSeed] = useState('')
  const [needSeed, setNeedSeed] = useState(false)

  const [result, setResult] = useState<RunResult | null>(null)
  const [past, setPast] = useState<PastRun[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [locked, setLocked] = useState(false)

  /**
   * Two views over the same data, not two tools.
   *
   * "Scan" runs prompts and charges credits; "AI Presence" reads what previous scans already
   * stored and charges nothing. They live together because the second is meaningless without
   * the first, and splitting them into separate sidebar entries would imply a second thing to
   * buy when the entitlement is one and the same.
   */
  const [tab, setTab] = useState<'scan' | 'presence'>('scan')

  const loadPast = useCallback(() => {
    fetch('/api/tools/ai-visibility')
      .then(async r => {
        if (r.status === 403) { setLocked(true); return null }
        return (await r.json()).data ?? null
      })
      .then(d => { if (Array.isArray(d)) setPast(d) })
      .catch(() => {})
  }, [])

  useEffect(() => { loadPast() }, [loadPast])

  /**
   * Three requests, not one: derive the prompts, walk them in batches, then store.
   *
   * Fifty live vendor lookups cannot sit inside one signed-in POST — Clerk's token expires 61s
   * after minting and a POST cannot be refreshed, so a long one can be rejected after the work
   * is done and the unit charged. The progress counter is deliberate: the waiting is the
   * evidence that real lookups are happening.
   */
  async function run() {
    setRunning(true); setError(''); setResult(null); setProgress(null)
    try {
      const promptsRes = await fetch('/api/tools/ai-visibility/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The domain decides the prompts. Without it the route can only expand a topic.
        body: JSON.stringify({ seed: seed.trim() || undefined, domain: domain.trim() || undefined }),
      })
      const promptsData = await promptsRes.json()
      if (!promptsRes.ok) {
        // A missing corpus is not an error to apologise for — it is a request for one input.
        if (/topic to start from/i.test(promptsData.error ?? '')) setNeedSeed(true)
        throw new Error(promptsData.error || 'Could not build a prompt list.')
      }
      const prompts: string[] = promptsData.data.prompts
      const promptSource: RunResult['promptSource'] = promptsData.data.source
      setProgress({ done: 0, total: prompts.length })

      const outcomes: Outcome[] = []
      for (let i = 0; i < prompts.length; i += BATCH) {
        const slice = prompts.slice(i, i + BATCH)
        const r = await fetch('/api/tools/ai-visibility/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brand: brand.trim(),
            domain: domain.trim() || undefined,
            prompts: slice,
          }),
        })
        const d = await r.json()
        if (!r.ok) {
          // Partial results are still worth storing, so stop the walk rather than discarding
          // what already came back.
          if (!outcomes.length) throw new Error(d.error || 'Lookup failed.')
          setError(`Stopped after ${outcomes.length} prompts: ${d.error ?? 'lookup failed'}`)
          break
        }
        outcomes.push(...d.data.outcomes)
        setProgress({ done: outcomes.length, total: prompts.length })
      }

      if (!outcomes.length) throw new Error('No prompts could be checked.')

      const storeRes = await fetch('/api/tools/ai-visibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brand: brand.trim(),
          domain: domain.trim() || undefined,
          promptSource,
          outcomes,
        }),
      })
      const stored = await storeRes.json()
      if (!storeRes.ok) throw new Error(stored.error || 'Could not save the run.')
      setResult(stored.data)
      loadPast()
    } catch (e) {
      setError(prev => prev || (e instanceof Error ? e.message : 'Something went wrong.'))
    } finally {
      setRunning(false)
      setProgress(null)
    }
  }

  async function openRun(id: string) {
    setError(''); setResult(null)
    try {
      const r = await fetch(`/api/tools/ai-visibility?id=${encodeURIComponent(id)}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Could not open that run.')
      // A stored run carries the same fields plus the detail blob, but not the recomputed
      // totals object, so rebuild the shape the renderer expects.
      const o: Outcome[] = d.data.outcomes ?? []
      setResult({
        id: d.data.id,
        brand: d.data.brand,
        domain: d.data.domain,
        promptSource: d.data.promptSource,
        promptsRun: d.data.promptCount,
        totalMentions: d.data.totalMentions,
        totalCitations: d.data.totalCitations,
        totals: surfaceTotals(o),
        outcomes: o,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }

  if (locked) {
    return (
      <div className="flex-1 overflow-y-auto p-6">
        <LockedState tool="AI Visibility" plan="Agency" />
      </div>
    )
  }

  // Domain is required: it is what decides the prompts. It was optional while they came from
  // the signed-in account's own Search Console, which is precisely the bug that fixed.
  const canRun =
    brand.trim().length > 1 &&
    domain.trim().length > 2 &&
    !running &&
    (!needSeed || seed.trim().length > 1)

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-6 py-3">
        <div>
          <h1 className="text-base font-bold text-slate-900">AI Visibility</h1>
          <div className="text-xs text-slate-400">
            Whether Google&rsquo;s AI answers name you for the queries you already rank for &mdash; and who they name instead
          </div>
        </div>
      </div>

      <div className="border-b border-slate-200 bg-white px-6">
        <div className="max-w-5xl mx-auto flex gap-1">
          {([['scan', 'Run a scan'], ['presence', 'AI Presence']] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`-mb-px border-b-2 px-3 py-2.5 text-xs font-bold transition-colors ${
                tab === key
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-400 hover:text-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'presence' ? (
        <div className="p-6 max-w-5xl mx-auto">
          <AiPresencePanel />
        </div>
      ) : (
      <div className="p-6 max-w-5xl mx-auto space-y-5">
        {/* What this measures, stated before the button, because "AI visibility" is a phrase
            other products use for different things. */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            <span className="font-bold text-slate-800">Every number here is read from a real AI answer.</span>{' '}
            We ask Google&rsquo;s AI Overviews and AI Mode the questions <em>this business</em>{' '}
            already appears for &mdash; from its Search Console when it is a property you have
            connected, otherwise from the keywords the domain ranks for &mdash; then count whether
            the answer names you and which sources it cited instead. Nothing is predicted or
            modelled. We measure Google&rsquo;s AI answers precisely, the surface that drives the
            most search traffic. ChatGPT, Gemini and Perplexity are a separate surface we
            don&rsquo;t guess at.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="aiv-brand" className="block text-xs font-bold text-slate-700 mb-1.5">
                Brand name
              </label>
              <input
                id="aiv-brand"
                value={brand}
                onChange={e => setBrand(e.target.value)}
                placeholder="Optmizly"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Type it the way someone would say it, not the legal name.
              </p>
            </div>
            <div>
              <label htmlFor="aiv-domain" className="block text-xs font-bold text-slate-700 mb-1.5">
                Domain
              </label>
              <input
                id="aiv-domain"
                value={domain}
                onChange={e => setDomain(e.target.value)}
                placeholder="optmizly.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Decides which questions we ask, so they describe this business. Also separates
                being <em>cited</em> as a source from merely being named.
              </p>
            </div>
          </div>

          {needSeed && (
            <div>
              <label htmlFor="aiv-seed" className="block text-xs font-bold text-slate-700 mb-1.5">
                Topic to start from
              </label>
              <input
                id="aiv-seed"
                value={seed}
                onChange={e => setSeed(e.target.value)}
                placeholder="e.g. seo tools for agencies"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-amber-700">
                No Search Console queries to work from, so prompts will be built from this topic
                instead. That is a reasonable proxy, but it is not evidence about your site &mdash;
                connect Search Console for that.
              </p>
            </div>
          )}

          {error && <p className="text-xs text-red-600 font-medium">{error}</p>}

          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={run}
              disabled={!canRun}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {running ? 'Checking…' : 'Check AI visibility'}
            </button>
            {progress && (
              <span className="text-xs text-slate-500 font-medium">
                {progress.done} of {progress.total} prompts checked
              </span>
            )}
            {!running && <span className="text-[11px] text-slate-400">3 analysis credits &middot; about a minute</span>}
          </div>
        </div>

        {result && <Results key={result.id} result={result} />}

        {past.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-slate-800 mb-3">
              Past runs <span className="font-normal text-slate-400">&mdash; the second one is a trend</span>
            </h2>
            <div className="divide-y divide-slate-100">
              {past.map(p => (
                <button
                  key={p.id}
                  onClick={() => openRun(p.id)}
                  className="w-full text-left flex items-center gap-4 py-2.5 hover:bg-slate-50 transition-colors rounded-lg px-2 -mx-2"
                >
                  <span className="text-xs text-slate-400 w-24 shrink-0 font-mono">
                    {new Date(p.createdAt).toISOString().slice(0, 10)}
                  </span>
                  <span className="text-sm font-semibold text-slate-800 flex-1 truncate">{p.brand}</span>
                  <span className="text-xs text-slate-500 shrink-0">
                    <b className="text-slate-800">{p.totalMentions}</b> mentions &middot;{' '}
                    <b className="text-slate-800">{p.totalCitations}</b> cited &middot; {p.promptCount} prompts
                  </span>
                  {/* Three sources, and only the weakest is a caveat worth an amber badge.
                      "ranked" is real data about that domain, just not its own Search Console. */}
                  {p.promptSource === 'ranked-keywords' && (
                    <span className="text-[10px] font-bold uppercase text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-full shrink-0">
                      ranked
                    </span>
                  )}
                  {p.promptSource !== 'search-console' && p.promptSource !== 'ranked-keywords' && (
                    <span className="text-[10px] font-bold uppercase text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full shrink-0">
                      topic
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  )
}

/** Rebuilt client-side when opening a stored run, which keeps only the per-prompt detail. */
function surfaceTotals(outcomes: Outcome[]): RunResult['totals'] {
  const blank = (): SurfaceTotals => ({ mentions: 0, cited: 0, answers: 0, failed: 0 })
  const t = { aiOverview: blank(), aiMode: blank() }
  for (const o of outcomes) {
    for (const k of ['aiOverview', 'aiMode'] as const) {
      const r = o[k]
      if (r === null) { t[k].failed++; continue }
      if (!r.answerPresent) continue
      t[k].answers++
      t[k].mentions += r.mentions
      if (r.cited) t[k].cited++
    }
  }
  return t
}
