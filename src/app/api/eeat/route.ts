import { NextRequest } from 'next/server'
import { requireAuth, AuthError, refundUsage } from '@/lib/auth'
import { apiError, apiSuccess } from '@/lib/api'
import { captureServerException } from '@/lib/posthog-server'
import { analyseEeat } from '@/lib/eeat'

export const runtime = 'nodejs'
// A run reserves about 6,000 of the 8,000 tokens a minute we are allowed, so a second one can
// queue for most of 30 seconds before it starts.
export const maxDuration = 60

export async function POST(req: NextRequest) {
  // Set once requireAuth has taken the unit, so the catch can hand it back.
  let charged: string | null = null
  let clerkId: string | null = null
  try {
    const user = await requireAuth('eeat')
    clerkId = user.clerkId
    charged = user.userId
    const { content, summary } = await req.json()
    if (!content || typeof content !== 'string' || !content.trim()) {
      throw new AuthError(400, 'Content is required')
    }
    // Prompt and parsing live in @/lib/eeat, shared with the public no-signup route so
    // the two cannot drift into scoring the same content differently.
    return apiSuccess({ ...(await analyseEeat(content, summary)), userPlan: user.plan })
  } catch (e) {
    // requireAuth charged before any work happened, so a run that ends here
    // never delivered what the user paid for. See CLAUDE.md.
    if (charged) await refundUsage(charged, 'eeat')

    await captureServerException(clerkId, e, { route: '/api/eeat' })
    return apiError(e)
  }
}
