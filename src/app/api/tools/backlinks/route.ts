import { NextRequest } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { callLLM, extractJSON, setTrackingUser } from '@/lib/llm'
import { apiError, apiSuccess } from '@/lib/api'
import { AuthError, getOrCreateUser, requireAuth, refundUsage } from '@/lib/auth'
import { canUseTool } from '@/lib/plans'
import { captureServerException } from '@/lib/posthog-server'
import { metrics } from '@/lib/metrics'
import { reasonText } from '@/lib/metrics/metric'
import { ratingBand } from '@/lib/backlink-report'

function extractDomain(input: string): string {
  return input.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '').toLowerCase().split('/')[0]
}

export const runtime = 'nodejs'
export const maxDuration = 60

async function getProUser() {
  const { userId: clerkId } = await auth()
  if (!clerkId) throw new AuthError(401, 'Not authenticated')
  const user = await getOrCreateUser(clerkId)
  if (!canUseTool(user.plan, 'backlinks')) throw new AuthError(403, 'PRO or AGENCY plan required')
  setTrackingUser(user.id)
  return user
}

const SYSTEM = `You are an expert link-building strategist with deep knowledge of real websites and publications across all industries. Generate highly specific, actionable backlink opportunities.

Return ONLY valid JSON in this exact format:
{
  "summary": "2-3 sentence overview of the link building strategy for this niche",
  "opportunities": [
    {
      "site_name": "Exact publication name (e.g. Search Engine Journal, Healthline, Forbes)",
      "site_url": "actual-domain.com",
      "link_type": "guest_post|resource_page|journalist_pitch|directory|podcast|broken_link|partnership|interview|roundup",
      "angle": "Specific pitch angle tailored to this site and the target domain",
      "why_relevant": "Why this site's audience would care about this content",
      "contact_approach": "Specific outreach strategy (editor name format, section to target, etc.)",
      "difficulty": "easy|medium|hard",
      "impact": "high|medium|low"
    }
  ]
}

Rules:
- Generate exactly 12 opportunities
- Use REAL, specific websites (not made-up ones)
- Mix 3 major publications, 5 mid-sized sites and 4 niche blogs
- Mix link types across the 12 opportunities
- Be hyper-specific to the niche — no generic opportunities
- Never state a domain authority, traffic or backlink figure. They are measured separately`

export async function GET() {
  let clerkId: string | null = null
  try {
    const user = await getProUser()
    clerkId = user.clerkId
    const projects = await prisma.backlinkProject.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { opportunities: true } },
        opportunities: { select: { status: true } },
      },
    })

    return apiSuccess(projects.map(p => ({
      id: p.id,
      name: p.name,
      domain: p.domain,
      niche: p.niche,
      totalOpportunities: p._count.opportunities,
      contactedCount: p.opportunities.filter(o => ['contacted', 'replied', 'secured'].includes(o.status)).length,
      securedCount: p.opportunities.filter(o => o.status === 'secured').length,
      aiSummary: p.aiSummary,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })))
  } catch (e) {
    await captureServerException(clerkId, e, { route: '/api/tools/backlinks' })
    return apiError(e)
  }
}

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    // Was getProUser() (tier check only, no quota) — this fires a real model call
    // plus a batch rating lookup per request, so it belongs behind the same
    // monthly-quota enforcement every other billable analysis in this codebase uses.
    const user = await requireAuth('backlinks')
    clerkId = user.clerkId
    charged = user.userId
    const { name, domain, niche, targetKeywords, contentBrief } = await req.json()

    if (!name?.trim()) throw new AuthError(400, 'Project name required')
    if (!domain?.trim()) throw new AuthError(400, 'Domain required')
    if (!niche?.trim()) throw new AuthError(400, 'Niche required')

    const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase()
    const kwList = Array.isArray(targetKeywords) ? targetKeywords : [targetKeywords]

    const prompt = `Find 12 backlink opportunities for this website:

Domain: ${cleanDomain}
Niche/Industry: ${niche}
Target Keywords: ${kwList.join(', ')}
Content Brief: ${contentBrief ?? 'General content about ' + niche}

Generate highly specific opportunities. Research real publications in the ${niche} space.`

    const raw = await callLLM(SYSTEM, prompt, 3000)
    const parsed = extractJSON<{
      summary: string
      opportunities: Array<{
        site_name: string
        site_url: string
        link_type: string
        angle: string
        why_relevant: string
        contact_approach: string
        difficulty: string
        impact: string
      }>
    }>(raw)

    const suggested = (parsed.opportunities ?? []).slice(0, 12)

    // The model names real-sounding publications from training data with no guarantee they
    // exist, so only a site with a measured rating is kept. Without the ratings we cannot tell
    // the real ones apart, and an invented site in an outreach list is worse than no list.
    const domainOf = (op: { site_url: string }) => extractDomain(op.site_url ?? '')
    const ratings = await metrics.getBulkDomainMetrics(suggested.map(domainOf), ['domainRating'])
    const opportunities = suggested.flatMap(op => {
      const rating = ratings.get(domainOf(op))!.domainRating
      return rating.value === null ? [] : [{ ...op, band: ratingBand(rating.value) }]
    })
    const failure = [...ratings.values()].map(r => r.domainRating.reason)
      .find(r => r && r !== 'no_data' && r !== 'invalid_domain')
    if (failure) {
      throw new AuthError(503, `We could not check the suggested sites: ${reasonText(failure)}. You have not been charged for this run.`)
    }

    if (!opportunities.length) {
      throw new AuthError(422, 'Could not find verifiable backlink opportunities for this niche. Try a broader or different niche.')
    }

    const project = await prisma.backlinkProject.create({
      data: {
        userId: user.userId,
        name: name.trim(),
        domain: cleanDomain,
        niche: niche.trim(),
        targetKeywords: JSON.stringify(kwList),
        contentBrief: contentBrief?.trim() ?? '',
        aiSummary: parsed.summary ?? '',
        opportunities: {
          create: opportunities.map(op => ({
            siteName: op.site_name ?? '',
            siteUrl: op.site_url ?? '',
            domainAuthority: op.band,
            linkType: op.link_type ?? 'guest_post',
            angle: op.angle ?? '',
            whyRelevant: op.why_relevant ?? '',
            contactApproach: op.contact_approach ?? '',
            difficulty: op.difficulty ?? 'medium',
            impact: op.impact ?? 'medium',
            status: 'prospecting',
          })),
        },
      },
      include: { opportunities: true },
    })

    return apiSuccess({ success: true, projectId: project.id, opportunityCount: project.opportunities.length })
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'backlinks')

    await captureServerException(clerkId, e, { route: '/api/tools/backlinks' })
    return apiError(e)
  }
}
