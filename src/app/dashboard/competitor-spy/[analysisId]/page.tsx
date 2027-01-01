'use client'

import { useEffect, useState, use } from 'react'
import Link from 'next/link'
import { exportCompetitorSpyCSV, exportCompetitorSpyPDF } from '@/lib/export'
import { MetricValue } from '@/components/metric-value'
import type { CompetitorReport, Listing } from '@/lib/competitor-report'
import { metricName, metricOrigin, reasonText } from '@/lib/metrics/metric'
import type { Metric } from '@/lib/metrics/types'

function DifficultyBadge({ metric }: { metric: Metric }) {
  const d = metric.value
  const color = d === null ? 'bg-slate-100 text-slate-500' : d < 40 ? 'bg-green-100 text-green-700' : d < 60 ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-600'
  return <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${color}`}><MetricValue metric={metric} prefix="KD " /></span>
}

/** Where a list's numbers come from, under its heading. */
function Origin({ metric }: { metric?: Metric }) {
  return metric ? <p className="text-[11px] text-slate-500 mb-3">{metricOrigin(metric)}</p> : null
}

function Missing({ list, none }: { list: Listing<unknown>; none: string }) {
  return <p className="text-xs text-slate-500 py-2">{!list.reason || list.reason === 'no_data' ? none : `Not available: ${reasonText(list.reason)}.`}</p>
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export default function CompetitorDetailPage({ params }: { params: Promise<{ analysisId: string }> }) {
  const { analysisId } = use(params)
  const [analysis, setAnalysis] = useState<CompetitorReport | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`/api/tools/competitor-spy/${analysisId}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { setAnalysis(data); setLoading(false) })
      .catch(() => setLoading(false))
  }, [analysisId])

  if (loading) return <div className="flex items-center justify-center flex-1 py-24 text-slate-400 text-sm">Loading analysis...</div>
  if (!analysis) return <div className="flex items-center justify-center flex-1 py-24 text-slate-400 text-sm">Analysis not found.</div>

  const threatColor = analysis.insights?.threatLevel === 'high' ? 'bg-red-100 text-red-700' : analysis.insights?.threatLevel === 'medium' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'
  const { metrics, topKeywords, topReferrers, topPages, keywordGaps, backlinksChange } = analysis
  const stats: Array<{ name: string; metric: Metric; suffix?: string; title?: string }> = [
    { name: 'monthly traffic', metric: metrics.traffic },
    { name: 'keywords ranked', metric: metrics.rankedKeywords },
    { name: 'domain score', metric: metrics.domainRating, suffix: '/100', title: "A rating from backlink data, a different metric and scale than Moz's Domain Authority" },
    { name: 'total backlinks', metric: metrics.backlinks },
    { name: 'referring domains', metric: metrics.referringDomains },
  ]

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-1">
          <Link href="/dashboard/competitor-spy" className="text-xs text-slate-400 hover:text-slate-600">← All Analyses</Link>
        </div>
        <div className="flex items-start justify-between mb-6">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-extrabold text-slate-900">{analysis.domainName}</h1>
              {analysis.insights?.threatLevel && (
                <span className={`text-xs font-bold uppercase px-2.5 py-1 rounded-full ${threatColor}`}>
                  {analysis.insights.threatLevel} threat
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-1">Last analyzed {new Date(analysis.analyzedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => exportCompetitorSpyCSV(analysis)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
            >
              ↓ CSV
            </button>
            <button
              onClick={() => exportCompetitorSpyPDF(analysis)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
            >
              ↓ PDF
            </button>
          </div>
        </div>

        {analysis.insightsWithheld && (
          <p className="mb-6 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">
            Some figures in this older report were stand-ins, not measurements. They now show as not available, and the
            AI notes written from them are hidden. Analyze {analysis.domainName} again for a fully measured report.
          </p>
        )}

        {/* AI Insights banner */}
        {analysis.insights && (
          <div className="mb-6 bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 rounded-xl p-5">
            <div className="grid grid-cols-3 gap-6">
              <div>
                <div className="text-xs font-bold text-orange-700 uppercase tracking-wider mb-2">Strengths</div>
                <ul className="space-y-1">
                  {(analysis.insights.strengths ?? []).map((s, i) => (
                    <li key={i} className="text-xs text-slate-700 flex gap-1.5"><span className="text-green-500 mt-0.5">✓</span>{s}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="text-xs font-bold text-orange-700 uppercase tracking-wider mb-2">Weaknesses</div>
                <ul className="space-y-1">
                  {(analysis.insights.weaknesses ?? []).map((w, i) => (
                    <li key={i} className="text-xs text-slate-700 flex gap-1.5"><span className="text-red-400 mt-0.5">✗</span>{w}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="text-xs font-bold text-orange-700 uppercase tracking-wider mb-2">Top Opportunity</div>
                <p className="text-sm text-slate-800 font-medium leading-snug">{analysis.insights.topOpportunity}</p>
              </div>
            </div>
          </div>
        )}

        {!analysis.insights && !analysis.insightsWithheld && (
          <p className="mb-6 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-4">AI notes were not available for this run. The measurements below are not affected.</p>
        )}

        {/* Two-column grid */}
        <div className="grid grid-cols-2 gap-5 mb-5">
          {/* Quick stats */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-bold text-slate-800 mb-3">Quick Stats</h2>
            {stats.map(({ name, metric, suffix, title }) => (
              <div key={name} className="flex justify-between items-start gap-3 py-2 border-b border-slate-50 last:border-0">
                <div>
                  <div className="text-xs text-slate-700" title={title}>{metricName(name, metric)}</div>
                  <div className="text-[11px] text-slate-500">
                    {metricOrigin(metric)}
                    {name === 'domain score' && analysis.earlierRatingScale && metric.value !== null && ' · earlier scale, not comparable with newer reports'}
                  </div>
                </div>
                <span className="text-xs font-bold text-slate-800 whitespace-nowrap"><MetricValue metric={metric} suffix={suffix} /></span>
              </div>
            ))}
            {backlinksChange && (
              <p className="text-[11px] text-slate-500 mt-2">
                Backlinks {backlinksChange.value >= 0 ? 'up' : 'down'} {Math.abs(backlinksChange.value).toLocaleString('en-US')} since your report from {shortDate(backlinksChange.since)}.
              </p>
            )}
            <p className="text-[11px] text-slate-500 mt-2">Traffic and keywords cover Google search in the United States.</p>
          </div>

          {/* Top keywords */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-bold text-slate-800 mb-1">Top 20 Keywords</h2>
            <Origin metric={topKeywords.rows?.[0]?.searchVolume} />
            {!topKeywords.rows?.length && <Missing list={topKeywords} none="No ranked keywords found for this site." />}
            <div className="overflow-y-auto max-h-72 space-y-1 pr-1">
              {(topKeywords.rows ?? []).map((k, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-400 font-mono w-4">{i + 1}</span>
                    <span className="text-xs text-slate-700">{k.keyword}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-400"><MetricValue metric={k.searchVolume} suffix="/mo" /></span>
                    <span className="text-xs font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded"><MetricValue metric={k.position} prefix="#" /></span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Backlinks */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-bold text-slate-800 mb-1">Top Backlink Sources</h2>
            <Origin metric={topReferrers.rows?.[0]?.backlinks} />
            {!topReferrers.rows?.length && <Missing list={topReferrers} none="No sites linking here were found." />}
            <div className="overflow-y-auto max-h-72 space-y-1 pr-1">
              {(topReferrers.rows ?? []).map((b, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-400 w-4">{i + 1}</span>
                    <span className="text-xs text-slate-700 font-medium">{b.domain}</span>
                    <span className="text-[10px] text-slate-400" title="A domain-rank score from backlink data, 0-100, a different metric than Moz's Domain Authority">Score <MetricValue metric={b.domainRating} /></span>
                  </div>
                  <span className="text-xs font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded"><MetricValue metric={b.backlinks} suffix=" links" /></span>
                </div>
              ))}
            </div>
          </div>

          {/* Top pages */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-bold text-slate-800 mb-1">Top Pages</h2>
            <Origin metric={topPages.rows?.[0]?.traffic} />
            {!topPages.rows?.length && <Missing list={topPages} none="No pages with search traffic found." />}
            <div className="overflow-y-auto max-h-72 space-y-1 pr-1">
              {(topPages.rows ?? []).map((p, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0">
                  <div className="flex-1 min-w-0 text-xs text-slate-700 font-medium truncate" title={p.url}>{p.url.replace(/^https?:\/\/[^/]+/, '') || '/'}</div>
                  <span className="text-xs font-bold text-blue-600 ml-3"><MetricValue metric={p.traffic} suffix=" est. visits/mo" /></span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Keyword opportunities */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 mb-5">
          <h2 className="text-sm font-bold text-slate-800 mb-1">
            Keyword Opportunities <span className="text-slate-500 font-normal">({keywordGaps.rows?.length ?? 0})</span>
          </h2>
          <Origin metric={keywordGaps.rows?.[0]?.searchVolume} />
          {!keywordGaps.rows?.length && (keywordGaps.reason === 'not_requested'
            ? <p className="text-xs text-slate-500 py-2">Add your own domain when you analyze a competitor to see keywords they rank for and you don&apos;t.</p>
            : <Missing list={keywordGaps} none={`No keywords found that ${analysis.domainName} ranks for and ${analysis.userDomain ?? 'your site'} does not.`} />)}
          {!!keywordGaps.rows?.length && <table className="w-full">
            <thead>
              <tr className="bg-slate-50">
                <th className="px-4 py-2 text-left text-xs font-bold text-slate-500 uppercase tracking-wider rounded-l-lg">Keyword</th>
                <th className="px-4 py-2 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">Search Volume</th>
                <th className="px-4 py-2 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">Difficulty</th>
                <th className="px-4 py-2 text-left text-xs font-bold text-slate-500 uppercase tracking-wider rounded-r-lg">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {keywordGaps.rows.map((g, i) => (
                <tr key={i} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 text-sm font-medium text-slate-800">{g.keyword}</td>
                  <td className="px-4 py-3 text-sm text-slate-600"><MetricValue metric={g.searchVolume} suffix="/mo" /></td>
                  <td className="px-4 py-3"><DifficultyBadge metric={g.difficulty} /></td>
                  <td className="px-4 py-3">
                    <Link href="/dashboard/ideas" className="text-xs font-bold text-brand-600 hover:text-brand-900">
                      Plan Content →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>}
        </div>

        {/* Content opportunities */}
        {analysis.contentOpps.length > 0 && <div className="bg-white border border-slate-200 rounded-xl p-5 mb-5">
          <h2 className="text-sm font-bold text-slate-800 mb-3">
            Content Opportunities <span className="text-slate-400 font-normal">({analysis.contentOpps.length})</span>
          </h2>
          <div className="grid grid-cols-3 gap-4">
            {analysis.contentOpps.map((o, i) => (
              <div key={i} className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-100 rounded-xl p-4">
                <div className="text-sm font-bold text-slate-800 leading-snug mb-2">{o.title}</div>
                <p className="text-xs text-amber-800 leading-relaxed mb-3">{o.opportunity}</p>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-orange-600">{o.searchVolume ? <MetricValue metric={o.searchVolume} suffix=" searches/mo" /> : null}</span>
                  <Link href="/dashboard/ideas" className="text-xs font-bold text-white bg-orange-500 px-2.5 py-1 rounded-lg hover:bg-orange-600 transition-colors">
                    Write →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>}

        {/* Missing entities */}
        {analysis.missingEntities.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-bold text-slate-800 mb-3">Missing Entities to Cover</h2>
            <div className="flex flex-wrap gap-2">
              {analysis.missingEntities.map((e, i) => (
                <span key={i} className="text-xs bg-purple-50 text-purple-700 border border-purple-100 px-3 py-1.5 rounded-full font-medium">{e}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
