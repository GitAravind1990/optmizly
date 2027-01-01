'use client'

import { useState } from 'react'
import Link from 'next/link'
import posthog from 'posthog-js'
import { trackAdConversion } from '@/lib/google-ads'
import { askForLate, collectLate, type LateTags } from '@/lib/late-answers'
import {
  FREE_AIV_CHECKS_PER_DAY,
  FREE_AIV_PROMPTS_PER_CHECK,
  MAX_BRAND_CHARS,
  MAX_PROMPT_CHARS,
  examplePrompts,
} from '@/lib/free-ai-visibility'

type Surface = {
  answerPresent: boolean
  mentions: number
  cited: boolean
  citedDomains: string[]
} | null

type Row = {
  prompt: string
  status: 'running' | 'done' | 'error' | 'capacity' | 'outage'
  aiOverview?: Surface
  aiMode?: Surface
  /** Answers Google had not finished when we stopped waiting. Gone once collected or given up on. */
  late?: LateTags
  message?: string
}

const SURFACES = [
  ['aiOverview', 'Google AI Overview'],
  ['aiMode', 'Google AI Mode'],
] as const

/** One line per surface. "No AI answer" and "an answer without you" are different findings,
 *  and a failed lookup is a third: none of them may read as another. */
function SurfaceLine({ label, s, domain, waiting }: { label: string; s: Surface | undefined; domain: string; waiting: boolean }) {
  let verdict: React.ReactNode
  let tone = 'text-slate-600'
  if (waiting) {
    verdict = 'Google is still writing this one…'
    tone = 'text-slate-500'
  } else if (s === null || s === undefined) {
    verdict = 'Could not check this one. Try the prompt again later.'
    tone = 'text-slate-500'
  } else if (!s.answerPresent) {
    verdict = 'Google showed no AI answer for this prompt.'
    tone = 'text-slate-500'
  } else if (s.cited) {
    verdict = <>Cites <strong>{domain}</strong>{s.mentions ? `, and names you ${s.mentions} time${s.mentions === 1 ? '' : 's'}` : ''}.</>
    tone = 'text-emerald-700'
  } else if (s.mentions) {
    verdict = <>Names you {s.mentions} time{s.mentions === 1 ? '' : 's'}, but doesn&rsquo;t cite your site.</>
    tone = 'text-amber-700'
  } else {
    verdict = 'Answers without naming or citing you.'
    tone = 'text-red-700'
  }
  const others = s?.answerPresent ? s.citedDomains.filter(d => d !== domain).slice(0, 6) : []
  return (
    <div className="mt-3">
      <p className="m-0 text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`m-0 mt-1 text-sm ${tone}`}>{verdict}</p>
      {others.length > 0 && (
        <p className="m-0 mt-1 text-xs text-slate-500">
          Cited instead: {others.join(', ')}
        </p>
      )}
    </div>
  )
}

export function FreeAiVisibilityChecker() {
  const [brand, setBrand] = useState('')
  const [domain, setDomain] = useState('')
  const [prompts, setPrompts] = useState<string[]>(Array(FREE_AIV_PROMPTS_PER_CHECK).fill(''))
  const [rows, setRows] = useState<Row[] | null>(null)
  const [checkedDomain, setCheckedDomain] = useState('')
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)

  const setPrompt = (i: number, v: string) => setPrompts(p => p.map((x, j) => (j === i ? v : x)))

  async function run(e: React.FormEvent) {
    e.preventDefault()
    const list = prompts.map(p => p.trim()).filter(Boolean)
    if (!brand.trim() || !domain.trim()) return setError('Enter your brand name and your website.')
    if (!list.length) return setError('Add at least one prompt, or use the examples.')
    setError('')
    setRunning(true)
    setCheckedDomain('')
    setRows(list.map(prompt => ({ prompt, status: 'running' })))
    posthog.capture('ai_visibility_free_started', { prompts: list.length })

    const update = (i: number, r: Partial<Row>) =>
      setRows(prev => prev && prev.map((x, j) => (j === i ? { ...x, ...r } : x)))

    let answered = false
    let found = ''
    const slow: Array<{ i: number; aiOverview: Surface; aiMode: Surface; late?: LateTags }> = []
    await Promise.all(list.map(async (prompt, i) => {
      try {
        const res = await fetch('/api/public/ai-visibility', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ brand, domain, prompt }),
        })
        const data = await res.json()
        if (!res.ok) return update(i, { status: 'error', message: data.error ?? 'Something went wrong.' })
        if (data.outage) return update(i, { status: 'outage' })
        if (data.capacityReached) return update(i, { status: 'capacity', message: data.message })
        if (data.domain) { found = data.domain; setCheckedDomain(data.domain) }
        const { aiOverview, aiMode, late } = data.outcome
        if (aiOverview || aiMode) answered = true
        if (late) slow.push({ i, aiOverview, aiMode, late })
        update(i, { status: 'done', aiOverview, aiMode, late })
      } catch {
        update(i, { status: 'error', message: 'Could not reach the checker. Check your connection and try again.' })
      }
    }))

    const ask = askForLate('/api/public/ai-visibility/late', { brand, domain: found })
    for (const { i, aiOverview, aiMode } of await collectLate(slow, ask)) {
      if (aiOverview || aiMode) {
        answered = true
        update(i, { aiOverview, aiMode, late: undefined })
      } else {
        update(i, { status: 'error', late: undefined, message: 'Google took too long to answer that prompt. It has not been counted, so try it again.' })
      }
    }

    setRunning(false)
    posthog.capture('ai_visibility_free_completed', { prompts: list.length })
    if (answered) trackAdConversion('free_tool')
  }

  const done = rows?.filter(r => r.status === 'done') ?? []
  const outage = rows?.some(r => r.status === 'outage') ?? false
  const answers = done.flatMap(r => [r.aiOverview, r.aiMode]).filter(s => s?.answerPresent)
  const named = answers.filter(s => s && (s.mentions > 0 || s.cited)).length
  const cited = answers.filter(s => s?.cited).length

  const input = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

  return (
    <div>
      <form onSubmit={run} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-800">
            Brand name
            <input className={`${input} mt-1.5 font-normal`} value={brand} maxLength={MAX_BRAND_CHARS}
              onChange={e => setBrand(e.target.value)} placeholder="Acme" />
          </label>
          <label className="block text-sm font-semibold text-slate-800">
            Website
            <input className={`${input} mt-1.5 font-normal`} value={domain}
              onChange={e => setDomain(e.target.value)} placeholder="acme.com" inputMode="url" />
          </label>
        </div>

        <div className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="m-0 text-sm font-semibold text-slate-800">
              Prompts: questions your customers ask Google
            </p>
            <button type="button" className="text-xs font-semibold text-blue-600 hover:underline"
              onClick={() => setPrompts(examplePrompts(brand))}>
              Use example prompts
            </button>
          </div>
          <div className="mt-2 space-y-2">
            {prompts.map((p, i) => (
              <input key={i} className={input} value={p} maxLength={MAX_PROMPT_CHARS}
                aria-label={`Prompt ${i + 1}`}
                onChange={e => setPrompt(i, e.target.value)}
                placeholder={i === 0 ? 'best project management tool for small teams' : `Prompt ${i + 1} (optional)`} />
            ))}
          </div>
        </div>

        <button type="submit" disabled={running}
          className="mt-5 w-full rounded-xl bg-blue-600 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-60">
          {running ? 'Checking Google’s AI answers…' : 'Check my AI visibility'}
        </button>
        <p className="m-0 mt-2 text-center text-xs text-slate-500">
          Free, no signup. {FREE_AIV_CHECKS_PER_DAY} checks a day, US results. Usually takes 20 to 40 seconds.
        </p>
        {error && <p className="m-0 mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</p>}
      </form>

      {rows && (
        <div className="mt-8" aria-live="polite">
          {done.length > 0 && !running && (
            <p className="mb-4 text-center text-base font-semibold text-slate-900">
              {answers.length === 0
                ? 'Google showed no AI answers for these prompts.'
                : `Named or cited in ${named} of ${answers.length} AI answer${answers.length === 1 ? '' : 's'}, with your site cited in ${cited}.`}
            </p>
          )}
          {outage && (
            <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <p className="m-0 text-sm font-bold text-slate-900">
                Google&rsquo;s AI results are temporarily unavailable
              </p>
              <p className="m-0 mt-1 text-sm text-slate-700">
                This is a problem with our data provider, not your site.{' '}
                {done.length > 0 ? 'Prompts without an answer weren’t' : 'Nothing was'} counted against your
                limit, so please check back later.
              </p>
            </div>
          )}
          <div className="space-y-4">
            {rows.map((r, i) => (
              <div key={i} className="rounded-2xl border border-slate-200 p-5">
                <p className="m-0 text-sm font-bold text-slate-900">&ldquo;{r.prompt}&rdquo;</p>
                {r.status === 'running' && <p className="m-0 mt-2 text-sm text-slate-500">Asking Google…</p>}
                {r.status === 'outage' && <p className="m-0 mt-2 text-sm text-slate-500">Not checked.</p>}
                {(r.status === 'error' || r.status === 'capacity') && (
                  <p className="m-0 mt-2 text-sm text-amber-700">{r.message}</p>
                )}
                {r.status === 'done' && SURFACES.map(([k, label]) => (
                  <SurfaceLine key={k} label={label} s={r[k]} domain={checkedDomain} waiting={!!r.late?.[k]} />
                ))}
              </div>
            ))}
          </div>

          {done.length > 0 && !running && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
              <p className="m-0 text-sm text-slate-700">
                AI answers change from day to day. To test the searches you already appear for in
                Search Console, keep each run so you can see the trend, and see which competitors
                get cited instead, use{' '}
                <Link href="/pricing" className="font-semibold text-blue-600 hover:underline">AI Visibility on the Agency plan</Link>.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
