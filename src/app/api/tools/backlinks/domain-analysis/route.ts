import { NextRequest } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { metrics } from '@/lib/metrics'
import { normalizeDomain, reasonText } from '@/lib/metrics/metric'
import { encodeBacklinks, readBacklinks } from '@/lib/backlink-report'
import { apiError, apiSuccess } from '@/lib/api'
import { AuthError, getOrCreateUser, requireAuth, refundUsage } from '@/lib/auth'
import { canUseTool } from '@/lib/plans'
import { captureServerException } from '@/lib/posthog-server'

export const runtime = 'nodejs'
export const maxDuration = 30

async function getProUser() {
  const { userId: clerkId } = await auth()
  if (!clerkId) throw new AuthError(401, 'Not authenticated')
  const user = await getOrCreateUser(clerkId)
  if (!canUseTool(user.plan, 'backlinks')) throw new AuthError(403, 'PRO or AGENCY plan required')
  return user
}

export async function GET() {
  let clerkId: string | null = null
  try {
    const user = await getProUser()
    clerkId = user.clerkId
    const analyses = await prisma.backlinkDomainAnalysis.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    })
    return apiSuccess(analyses.map(readBacklinks))
  } catch (e) {
    await captureServerException(clerkId, e, { route: '/api/tools/backlinks/domain-analysis' })
    return apiError(e)
  }
}

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    // Was getProUser() (tier check only, no quota) — the lookup
    // belongs behind the same monthly-quota enforcement every other
    // billable analysis uses.
    const user = await requireAuth('backlinks')
    clerkId = user.clerkId
    charged = user.userId
    const { domain: rawDomain } = await req.json()
    if (!rawDomain?.trim()) throw new AuthError(400, 'Domain required')

    const domain = normalizeDomain(String(rawDomain))
    if (!domain) throw new AuthError(400, 'Invalid domain. Enter a domain like "ahrefs.com"')

    const links = await metrics.getBacklinks(domain)
    const { backlinks, referringDomains, domainRating } = links.metrics
    // Nothing measured is not an analysis. Thrown, so the catch refunds the run.
    if (backlinks.value === null && referringDomains.value === null && domainRating.value === null) {
      throw backlinks.reason === 'no_data'
        ? new AuthError(422, `There is no backlink data for ${domain} yet. New sites can take a while to appear. You have not been charged for this run.`)
        : new AuthError(503, `We could not analyze ${domain}: ${reasonText(backlinks.reason)}. You have not been charged for this run.`)
    }

    const analysis = await prisma.backlinkDomainAnalysis.create({
      data: {
        userId: user.userId,
        domain,
        // readBacklinks() is the only reader, and takes everything from this snapshot. The
        // number columns cannot say "not available", so they are left at their defaults.
        topBacklinks: encodeBacklinks(links),
        topReferringDomains: '[]',
      },
    })

    return apiSuccess({ success: true, analysisId: analysis.id })
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'backlinks')

    await captureServerException(clerkId, e, { route: '/api/tools/backlinks/domain-analysis' })
    return apiError(e)
  }
}
