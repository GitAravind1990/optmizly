import { NextRequest } from 'next/server'
import { requireToolAccess, AuthError } from '@/lib/auth'
import { apiError, apiSuccess } from '@/lib/api'
import { captureServerException } from '@/lib/posthog-server'
import { lateOutcomes, readLateItems } from '@/lib/ai-visibility'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Two surfaces for each of a run's 25 prompts. */
const MAX_ITEMS = 50

/**
 * Collects answers that finished after the batch route stopped waiting for them.
 *
 * Unbilled, and free to us too: DataForSEO charged for the lookup when it ran. Each call only
 * looks at what is ready now, so it stays short, and the page asks again for the rest.
 */
export async function POST(req: NextRequest) {
  let clerkId: string | null = null
  try {
    const user = await requireToolAccess('ai-visibility')
    clerkId = user.clerkId
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const brand = typeof body.brand === 'string' ? body.brand.trim().slice(0, 120) : ''
    const domain = typeof body.domain === 'string' ? body.domain.trim().slice(0, 253) : null
    const items = readLateItems(body.items, MAX_ITEMS)
    if (!brand || !items.length) throw new AuthError(400, 'Nothing to collect')
    return apiSuccess({ answers: await lateOutcomes(items, brand, domain) })
  } catch (e) {
    await captureServerException(clerkId, e, { route: '/api/tools/ai-visibility/late' })
    return apiError(e)
  }
}
