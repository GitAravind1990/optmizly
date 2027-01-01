import { NextRequest } from 'next/server'
import { AuthError } from '@/lib/auth'
import { apiError, apiSuccess } from '@/lib/api'
import { captureServerException } from '@/lib/posthog-server'
import { consumeDailyIpQuota } from '@/lib/public-rate-limit'
import { lateOutcomes, readLateItems } from '@/lib/ai-visibility'
import { outageMonitor } from '@/lib/vendor-outage'
import { FREE_AIV_PROMPTS_PER_CHECK, FREE_AIV_PROMPTS_PER_DAY, MAX_BRAND_CHARS, normalizeDomain } from '@/lib/free-ai-visibility'

export const runtime = 'nodejs'
export const maxDuration = 60

/** A check asks at most nine times. Costs us nothing, but an open endpoint still needs a limit. */
const ASKS_PER_DAY = FREE_AIV_PROMPTS_PER_DAY * 10

const googleAnswers = outageMonitor('dataforseo-live-serp')

/** The free checker's half of /api/tools/ai-visibility/late: collects slow answers, runs nothing. */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const brand = typeof body.brand === 'string' ? body.brand.trim() : ''
    const domain = normalizeDomain(typeof body.domain === 'string' ? body.domain : '')
    const items = readLateItems(body.items, FREE_AIV_PROMPTS_PER_CHECK * 2)
    if (!brand || brand.length > MAX_BRAND_CHARS || !domain || !items.length) throw new AuthError(400, 'Nothing to collect')

    const quota = await consumeDailyIpQuota(req, 'ai-visibility-late', ASKS_PER_DAY)
    if (!quota.allowed) throw new AuthError(429, 'Too many requests today.')

    const answers = await lateOutcomes(items, brand, domain)
    // A slow answer is still an answer: the vendor is up.
    if (Object.values(answers).some(Boolean)) await googleAnswers.answered()
    return apiSuccess({ answers })
  } catch (e) {
    await captureServerException(null, e, { route: '/api/public/ai-visibility/late' })
    return apiError(e)
  }
}
