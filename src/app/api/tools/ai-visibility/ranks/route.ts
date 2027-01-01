import { NextRequest } from 'next/server'
import { AuthError, requireToolAccess } from '@/lib/auth'
import { apiError, apiSuccess } from '@/lib/api'
import { prisma } from '@/lib/prisma'
import { parseOutcomes, toHost } from '@/lib/ai-presence/derive'

export const runtime = 'nodejs'

/**
 * Average Google position for a stored scan's queries, from Search Console rows already synced.
 *
 * Reads only, so it charges nothing. Covers the 90 days before the scan, the same window its
 * queries were chosen from, and only rows for the scanned site.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireToolAccess('ai-visibility')
    const id = new URL(req.url).searchParams.get('id') ?? ''
    const run = await prisma.aiVisibilityRun.findFirst({
      where: { id, userId: user.userId },
      select: { domain: true, promptSource: true, detail: true, createdAt: true },
    })
    if (!run) throw new AuthError(404, 'Run not found')

    const host = toHost(run.domain)
    if (run.promptSource !== 'search-console' || !host) return apiSuccess({ ranks: {} })

    const rows = await prisma.gscQueryRow.findMany({
      where: {
        userId: user.userId,
        query: { in: parseOutcomes(run.detail).map(o => o.prompt) },
        date: { gte: new Date(run.createdAt.getTime() - 90 * 864e5), lte: run.createdAt },
      },
      select: { siteUrl: true, query: true, position: true, impressions: true },
    })

    const sums = new Map<string, { weighted: number; impressions: number }>()
    for (const r of rows) {
      if (toHost(r.siteUrl.replace(/^sc-domain:/, '')) !== host || r.position <= 0 || r.impressions <= 0) continue
      const s = sums.get(r.query) ?? { weighted: 0, impressions: 0 }
      sums.set(r.query, { weighted: s.weighted + r.position * r.impressions, impressions: s.impressions + r.impressions })
    }
    return apiSuccess({
      ranks: Object.fromEntries([...sums].map(([q, s]) => [q, Math.round((s.weighted / s.impressions) * 10) / 10])),
    })
  } catch (e) {
    return apiError(e)
  }
}
