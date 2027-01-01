'use client'

import { useState, useEffect, use } from 'react'
import Link from 'next/link'
import { MetricValue } from '@/components/metric-value'
import { reportBand, scaleNote, type BacklinkReport } from '@/lib/backlink-report'
import { metricOrigin } from '@/lib/metrics/metric'

const TABS = ['Overview', 'Backlinks', 'Referring Domains'] as const
type Tab = typeof TABS[number]

export default function BacklinkAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [analysis, setAnalysis] = useState<BacklinkReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('Overview')

  useEffect(() => {
    fetch(`/api/tools/backlinks/domain-analysis/${id}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { setAnalysis(d); setLoading(false) })
  }, [id])

  if (loading) return <div className="flex-1 flex items-center justify-center text-slate-400">Loading report...</div>
  if (!analysis) return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center">
        <div className="w-12 h-12 rounded-2xl bg-red-50 flex items-center justify-center mx-auto mb-2">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-red-400"><line x1="6" y1="6" x2="16" y2="16"/><line x1="16" y1="6" x2="6" y2="16"/></svg>
        </div>
        <div className="font-bold text-slate-700">Analysis not found</div>
        <Link href="/dashboard/backlinks" className="text-sm text-blue-600 mt-2 inline-block">← Back</Link>
      </div>
    </div>
  )


  return (
    <div className="flex-1 overflow-y-auto">
      {/* Header */}
      <div className="px-6 pt-5 pb-4 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <Link href="/dashboard/backlinks" className="text-sm text-slate-400 hover:text-slate-600">← Back</Link>
          <h1 className="text-xl font-black text-slate-800">{analysis.domain}</h1>
          <span className="text-xs text-slate-400 ml-auto">
            Data fetched {new Date(analysis.createdAt).toLocaleDateString()}
          </span>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 mt-3">
          {TABS.map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t ? 'bg-blue-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="px-6 py-5 space-y-5 pb-10">

        {/* ── OVERVIEW TAB ── */}
        {tab === 'Overview' && (
          <>
            {(() => {
              const rating = analysis.metrics.domainRating
              const band = reportBand(analysis)
              const width = (rating.value ?? 0) * (analysis.ratingScale === 'earlier-10' ? 10 : 1)
              return (
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-white rounded-xl border border-slate-200 p-6 text-center">
                    <div className={rating.value === null ? 'text-lg leading-[48px]' : `text-5xl font-black ${band === 'high' ? 'text-green-600' : band === 'medium' ? 'text-amber-600' : 'text-slate-600'}`}>
                      <MetricValue metric={rating} digits={analysis.ratingScale === 'earlier-10' ? 2 : 0} />
                    </div>
                    <div className="text-sm font-semibold text-slate-600 mt-1">Estimated Domain Score</div>
                    <div className="text-[11px] text-slate-500">{scaleNote(analysis.ratingScale)} · {metricOrigin(rating)}</div>
                    <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full rounded-full ${band === 'high' ? 'bg-green-500' : band === 'medium' ? 'bg-amber-500' : 'bg-slate-400'}`} style={{ width: `${Math.min(width, 100)}%` }} />
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 p-6 text-center">
                    <div className={analysis.metrics.referringDomains.value === null ? 'text-lg leading-[48px]' : 'text-5xl font-black text-purple-700'}>
                      <MetricValue metric={analysis.metrics.referringDomains} />
                    </div>
                    <div className="text-sm font-semibold text-slate-600 mt-1">Referring Domains</div>
                    <div className="text-[11px] text-slate-500">{metricOrigin(analysis.metrics.referringDomains)}</div>
                  </div>
                </div>
              )
            })()}

            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <div className="text-sm font-semibold text-blue-800 mb-2">About Domain Score</div>
              <p className="text-xs text-blue-700">
                DataForSEO&apos;s 0–100 estimate of how strong a site&apos;s backlinks are. It is a different metric and scale from Moz Domain Authority.
                {analysis.ratingScale !== 'current' && ' This analysis used an earlier scale, so do not compare it with newer ones.'}
              </p>
              {analysis.ratingScale === 'current' && (
                <div className="grid grid-cols-3 gap-2 mt-3 text-center text-[11px]">
                  {[
                    { range: '0–44', label: 'Low', color: 'bg-slate-100 text-slate-600' },
                    { range: '45–80', label: 'Moderate', color: 'bg-amber-100 text-amber-800' },
                    { range: '81–100', label: 'High', color: 'bg-green-100 text-green-800' },
                  ].map(b => (
                    <div key={b.range} className={`rounded-lg px-2 py-1.5 font-semibold ${b.color}`}>{b.range}: {b.label}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Backlink profile */}
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <div className="text-sm font-semibold text-slate-700">Backlink Profile</div>
              <p className="text-[11px] text-slate-500 mb-3">{metricOrigin(analysis.metrics.backlinks)}</p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {[
                  { label: 'Total Backlinks', metric: analysis.metrics.backlinks },
                  { label: 'Referring Domains', metric: analysis.metrics.referringDomains },
                  { label: 'Referring IPs', metric: analysis.profile.referringIPs },
                  { label: 'Broken Backlinks', metric: analysis.profile.brokenBacklinks },
                  { label: 'Nofollow Links', metric: analysis.profile.nofollowLinks },
                  { label: 'Spam Score (Est.)', metric: analysis.profile.spamScore, suffix: '/100' },
                ].map(m => (
                  <div key={m.label} className="bg-slate-50 rounded-lg p-3 text-center">
                    <div className={m.metric.value === null ? 'text-sm leading-7' : 'text-lg font-bold text-slate-700'}><MetricValue metric={m.metric} suffix={m.suffix} /></div>
                    <div className="text-[11px] text-slate-600">{m.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* ── BACKLINKS / REFERRING DOMAINS TABS ── */}
        {(tab === 'Backlinks' || tab === 'Referring Domains') && (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-3">
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-slate-400"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            </div>
            <div className="text-lg font-bold text-slate-700 mb-1">Coming Soon</div>
          </div>
        )}
      </div>
    </div>
  )
}
