import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { callLLM } from '@/lib/llm'
import { apiError, apiSuccess } from '@/lib/api'
import { AuthError, requireAuth, refundUsage } from '@/lib/auth'
import { getOrganicRank, isDataForSEOConfigured, settledOrNull } from '@/lib/dataforseo'
import { metrics, type Metric } from '@/lib/metrics'
import { metricOrigin } from '@/lib/metrics/metric'
import { captureServerException } from '@/lib/posthog-server'

export const runtime = 'nodejs'
export const maxDuration = 60

// aiSummary gets interpolated straight into reportHtml, which the public report
// page renders via dangerouslySetInnerHTML — escape first so the model's raw text
// output is never treated as HTML, then convert its habitual markdown **bold**
// (never instructed, but consistently produced) into real <strong> tags instead of
// leaving literal asterisks visible in a client-facing document.
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function renderSummary(s: string): string {
  return escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
}

function cleanDomain(input: string): string {
  return input.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '').toLowerCase().split('/')[0]
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** A keyword we could not look up is not a keyword that did not rank, and this goes to the
 *  agency's own client, so the two are never described the same way. */
function noRankingsText(tracked: number, unchecked: number): string {
  if (tracked === 0) return 'No keywords are being tracked yet'
  if (unchecked === 0) return 'No tracked keywords ranked in the top 100 this period'
  return `${unchecked} of ${tracked} tracked keywords could not be checked this time. None of the others ranked in the top 100.`
}

function changeNote(current: number | null, change: number | null): string {
  if (current === null) return 'not available this time'
  return change === null ? 'no earlier figure' : 'vs last month'
}

function generateReportHtml(data: {
  client: { name: string; website: string; brandColor: string }
  month: number
  year: number
  avgPosition: number | null
  topKeywords: Array<{ keyword: string; position: number }>
  trackedCount: number
  uncheckedCount: number
  trafficCurrent: number | null
  trafficChange: number | null
  backlinksTotal: number | null
  backlinksAdded: number | null
  aiSummary: string
  domainAuthority: number | null
  sources: Record<'traffic' | 'backlinks' | 'domainRating', Metric>
}): string {
  const { client, month, year, avgPosition, topKeywords, trackedCount, uncheckedCount, trafficCurrent, trafficChange, backlinksTotal, backlinksAdded, aiSummary, domainAuthority, sources } = data
  const origin = (m: Metric) => `<div style="font-size:11px;color:#64748b;margin-top:2px">${escapeHtml(metricOrigin(m))}</div>`
  const monthName = MONTH_NAMES[month - 1]
  // This template gets rendered on a public, unauthenticated page via
  // dangerouslySetInnerHTML — every one of these is agency-user-supplied at client
  // creation/update time (name, website, brandColor) or from the user's own tracked-
  // keyword list, so none of it can be trusted as pre-sanitized HTML/attribute-safe text.
  const safeName = escapeHtml(client.name)
  const safeWebsite = escapeHtml(client.website)
  const brand = escapeHtml(client.brandColor ?? '#6366f1')

  const trafficColor = trafficChange === null ? '#64748b' : trafficChange >= 0 ? '#22c55e' : '#ef4444'
  const trafficChangeText = trafficChange === null ? '—' : `${trafficChange >= 0 ? '+' : ''}${trafficChange}%`
  const backlinksAddedText = backlinksAdded === null ? '—' : `${backlinksAdded >= 0 ? '+' : ''}${backlinksAdded}`

  const topKwRows = topKeywords.length
    ? topKeywords
        .map(
          ({ keyword, position }) => `
        <tr style="border-bottom:1px solid #f1f5f9">
          <td style="padding:10px 16px;font-size:14px;color:#334155">${escapeHtml(keyword)}</td>
          <td style="padding:10px 16px;font-size:14px;text-align:center">
            <span style="background:${position <= 10 ? '#dcfce7' : position <= 20 ? '#fef9c3' : '#fee2e2'};
              color:${position <= 10 ? '#15803d' : position <= 20 ? '#854d0e' : '#b91c1c'};
              padding:2px 10px;border-radius:9999px;font-weight:700;font-size:13px">#${position}</span>
          </td>
        </tr>`
        )
        .join('')
    : `<tr><td colspan="2" style="padding:16px;font-size:13px;color:#94a3b8;text-align:center">${noRankingsText(trackedCount, uncheckedCount)}</td></tr>`
  const uncheckedRow = topKeywords.length && uncheckedCount
    ? `<tr><td colspan="2" style="padding:12px 16px;font-size:12px;color:#94a3b8">${uncheckedCount} of ${trackedCount} tracked keywords could not be checked this time and are not included.</td></tr>`
    : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>SEO Report — ${safeName} — ${monthName} ${year}</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc">
  <div style="max-width:800px;margin:40px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 32px rgba(0,0,0,.08)">
    <!-- Header -->
    <div style="background:${brand};padding:40px;color:#fff">
      <div style="display:flex;justify-content:space-between;align-items:flex-start">
        <div>
          <div style="font-size:28px;font-weight:800;margin-bottom:4px">${safeName}</div>
          <div style="font-size:14px;opacity:.85">${safeWebsite}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:22px;font-weight:700">${monthName} ${year}</div>
          <div style="font-size:13px;opacity:.85">Monthly SEO Report</div>
        </div>
      </div>
    </div>

    <!-- Metrics grid -->
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:#e2e8f0;margin:0">
      <div style="background:#fff;padding:24px;text-align:center">
        <div style="font-size:32px;font-weight:800;color:${brand}">${avgPosition ?? '—'}</div>
        <div style="font-size:12px;color:#64748b;margin-top:4px;font-weight:600">Avg. Position</div>
      </div>
      <div style="background:#fff;padding:24px;text-align:center">
        <div style="font-size:32px;font-weight:800;color:${trafficColor}">${trafficChangeText}</div>
        <div style="font-size:12px;color:#64748b;margin-top:4px;font-weight:600">Traffic Change</div>
      </div>
      <div style="background:#fff;padding:24px;text-align:center">
        <div style="font-size:32px;font-weight:800;color:${brand}">${backlinksAddedText}</div>
        <div style="font-size:12px;color:#64748b;margin-top:4px;font-weight:600">Change in Backlinks</div>
      </div>
      <div style="background:#fff;padding:24px;text-align:center">
        <div style="font-size:32px;font-weight:800;color:${brand}">${domainAuthority ?? '—'}</div>
        <div style="font-size:12px;color:#64748b;margin-top:4px;font-weight:600">Est. Domain Score (0–100)</div>
        ${origin(sources.domainRating)}
      </div>
    </div>

    <!-- Body -->
    <div style="padding:40px">
      <!-- AI Summary -->
      <h2 style="font-size:18px;font-weight:700;color:#1e293b;margin:0 0 12px">Executive Summary</h2>
      <p style="font-size:14px;line-height:1.7;color:#475569;background:#f8fafc;padding:20px;border-radius:10px;border-left:4px solid ${brand};margin:0 0 32px">${renderSummary(aiSummary)}</p>

      <!-- Top keywords -->
      <h2 style="font-size:18px;font-weight:700;color:#1e293b;margin:0 0 12px">Top Keyword Rankings</h2>
      <table style="width:100%;border-collapse:collapse;margin-bottom:32px">
        <thead>
          <tr style="background:#f8fafc">
            <th style="padding:10px 16px;text-align:left;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.05em">Keyword</th>
            <th style="padding:10px 16px;text-align:center;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.05em">Position</th>
          </tr>
        </thead>
        <tbody>${topKwRows}${uncheckedRow}</tbody>
      </table>

      <!-- Traffic + Backlinks -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:32px">
        <div style="border:1px solid #e2e8f0;border-radius:12px;padding:24px">
          <h3 style="font-size:15px;font-weight:700;color:#1e293b;margin:0 0 16px">Organic Traffic</h3>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-size:28px;font-weight:800;color:#1e293b">${trafficCurrent !== null ? trafficCurrent.toLocaleString() : '—'}</div>
              <div style="font-size:13px;color:#64748b">Est. organic visits a month (Google, US)</div>
              ${origin(sources.traffic)}
            </div>
            <div style="text-align:right">
              <div style="font-size:20px;font-weight:700;color:${trafficColor}">${trafficChangeText}</div>
              <div style="font-size:13px;color:#64748b">${changeNote(trafficCurrent, trafficChange)}</div>
            </div>
          </div>
        </div>
        <div style="border:1px solid #e2e8f0;border-radius:12px;padding:24px">
          <h3 style="font-size:15px;font-weight:700;color:#1e293b;margin:0 0 16px">Backlink Profile</h3>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-size:28px;font-weight:800;color:#1e293b">${backlinksTotal !== null ? backlinksTotal.toLocaleString() : '—'}</div>
              <div style="font-size:13px;color:#64748b">Total backlinks</div>
              ${origin(sources.backlinks)}
            </div>
            <div style="text-align:right">
              <div style="font-size:20px;font-weight:700;color:${backlinksAdded === null ? '#64748b' : backlinksAdded >= 0 ? '#22c55e' : '#ef4444'}">${backlinksAddedText}</div>
              <div style="font-size:13px;color:#64748b">${changeNote(backlinksTotal, backlinksAdded)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Footer -->
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:24px 40px;display:flex;justify-content:space-between;align-items:center">
      <div style="font-size:13px;color:#94a3b8">Generated by Optmizly</div>
      <div style="font-size:13px;color:#94a3b8">Confidential — ${safeName} — ${monthName} ${year}</div>
    </div>
  </div>
</body>
</html>`
}

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    // Was getAgencyUser() (tier check only, no quota) — this fires the model plus
    // real OpenPageRank/DataForSEO lookups per request. 'client-reports' was never
    // registered in PLAN_TOOLS, so this route had no quota path to plug into until
    // now (added to the AGENCY tool list alongside this fix).
    const user = await requireAuth('client-reports')
    clerkId = user.clerkId
    charged = user.userId
    const { clientId, month, year } = await req.json()

    if (!clientId || !month || !year) throw new AuthError(400, 'clientId, month, and year are required')

    if (!isDataForSEOConfigured()) {
      throw new AuthError(503, 'Report generation is temporarily unavailable. Please try again later.')
    }

    const client = await prisma.client.findUnique({ where: { id: clientId } })
    if (!client || client.agencyId !== user.userId) throw new AuthError(404, 'Client not found')

    const keywords: string[] = JSON.parse(client.trackKeywords || '[]')
    const domain = cleanDomain(client.website)

    // Real per-keyword rank, backlinks and traffic. None depends on another, and together they
    // leave time for the summary inside maxDuration even when the rank lookups are slow.
    const [rankResults, { metrics: measured }] = await Promise.all([
      Promise.allSettled(keywords.map(kw => getOrganicRank(kw, domain, 'US', 'desktop'))),
      metrics.getDomainMetrics(domain, { fields: ['traffic', 'backlinks', 'domainRating'] }),
    ])

    const uncheckedCount = rankResults.filter(r => settledOrNull(r) === null).length
    if (keywords.length > 0 && uncheckedCount === keywords.length) {
      throw new AuthError(503, 'Google rankings are temporarily unavailable from our data provider, so no report was created. Your credits were returned. Please try again later.')
    }
    const rankings: Record<string, number> = {}
    for (let i = 0; i < keywords.length; i++) {
      const result = settledOrNull(rankResults[i])
      if (result?.found && result.rank !== null) rankings[keywords[i]] = result.rank
    }
    const rankedEntries = Object.entries(rankings).sort((a, b) => a[1] - b[1])
    const avgPosition = rankedEntries.length
      ? Math.round(rankedEntries.reduce((s, [, v]) => s + v, 0) / rankedEntries.length)
      : null
    const topKeywords = rankedEntries.slice(0, 5).map(([keyword, position]) => ({ keyword, position }))

    // Null, never 0, when there is no measurement: these reports go to the agency's customers.
    const trafficCurrent = measured.traffic.value === null ? null : Math.round(measured.traffic.value)
    const backlinksTotal = measured.backlinks.value
    const domainAuthority = measured.domainRating.value

    // Month-over-month deltas against this client's own most recent prior report —
    // null (shown as "first report") when there's nothing real to compare against yet.
    const priorReport = await prisma.clientReport.findFirst({
      where: { clientId, OR: [{ year: { lt: year } }, { year, month: { lt: month } }] },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    })
    const backlinksAdded = (priorReport?.backlinksTotal != null && backlinksTotal !== null)
      ? backlinksTotal - priorReport.backlinksTotal
      : null
    const trafficChange = (priorReport?.trafficCurrent != null && priorReport.trafficCurrent > 0 && trafficCurrent !== null)
      ? Math.round(((trafficCurrent - priorReport.trafficCurrent) / priorReport.trafficCurrent) * 100)
      : null

    const aiSummary = await callLLM(
      'You are a professional SEO analyst writing concise monthly reports for agency clients. Be data-driven, specific, and encouraging. Write in third person about the client. Where a metric is noted as "not available this month", say only that, without a number or a reason. Never describe a keyword that could not be checked as not ranking.',
      `Generate a professional 150-200 word SEO executive summary for ${client.name} (${client.website}) for ${MONTH_NAMES[month - 1]} ${year}.

Data:
- Average keyword position: ${avgPosition ?? 'not available this month'}
- Top keywords: ${topKeywords.length ? topKeywords.map(k => `"${k.keyword}" at #${k.position}`).join(', ') : noRankingsText(keywords.length, uncheckedCount)}${topKeywords.length && uncheckedCount ? ` (${uncheckedCount} of ${keywords.length} tracked keywords could not be checked)` : ''}
- Estimated organic traffic: ${trafficCurrent !== null ? `${trafficCurrent.toLocaleString()} visits/month` : 'not available this month'}${trafficChange !== null ? ` (${trafficChange >= 0 ? '+' : ''}${trafficChange}% vs last month)` : ''}
- Backlinks: ${backlinksTotal !== null ? backlinksTotal.toLocaleString() : 'not available this month'}${backlinksAdded !== null ? ` (${backlinksAdded >= 0 ? '+' : ''}${backlinksAdded} vs last month)` : ''}
- Domain score (0-100, estimated): ${domainAuthority ?? 'not available this month'}

Write a professional summary highlighting wins, opportunities, and next steps.`,
      500,
      'claude-haiku-4-5-20251001'
    )

    const reportHtml = generateReportHtml({
      client: { name: client.name, website: client.website, brandColor: client.brandColor },
      month,
      year,
      avgPosition,
      topKeywords,
      trackedCount: keywords.length,
      uncheckedCount,
      trafficCurrent,
      trafficChange,
      backlinksTotal,
      backlinksAdded,
      aiSummary,
      domainAuthority,
      sources: measured,
    })

    const report = await prisma.clientReport.create({
      data: {
        clientId: client.id,
        month,
        year,
        keywordRankings: JSON.stringify(rankings),
        trafficChange,
        trafficCurrent,
        backlinksAdded,
        topPerformers: JSON.stringify(topKeywords),
        domainAuthority,
        // The column is a 32-bit integer and some sites have billions. The report shows the real one.
        backlinksTotal: backlinksTotal !== null && backlinksTotal <= 2_147_483_647 ? backlinksTotal : null,
        reportHtml,
      },
    })

    return apiSuccess({ id: report.id, success: true, reportUrl: `/agency/reports/${report.id}` }, 201)
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'client-reports')

    await captureServerException(clerkId, e, { route: '/api/agency/reports/generate' })
    return apiError(e)
  }
}
