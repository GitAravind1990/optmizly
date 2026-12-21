import { NextRequest } from 'next/server'
import { apiError, apiSuccess } from '@/lib/api'
import { AuthError } from '@/lib/auth'
import { captureServerException } from '@/lib/posthog-server'
import { consumeDailyIpQuota } from '@/lib/public-rate-limit'
import { runPrompt } from '@/lib/ai-visibility'
import {
  AI_VISIBILITY_PUBLIC_DAILY_PROMPTS,
  VENDOR_DATAFORSEO_AI_PUBLIC,
  VendorBudgetExceededError,
  reserveVendorRequests,
} from '@/lib/vendor-budget'
import {
  FREE_AIV_CHECKS_PER_DAY,
  FREE_AIV_PROMPTS_PER_DAY,
  MAX_BRAND_CHARS,
  MAX_PROMPT_CHARS,
  normalizeDomain,
} from '@/lib/free-ai-visibility'

export const runtime = 'nodejs'

/** One prompt is two DataForSEO live calls run together. Measured at ~16s on 2026-12-21;
 *  60 leaves room for a slow AI Mode answer without letting a hung socket hold a lambda. */
export const maxDuration = 60

/**
 * The free AI visibility checker — one prompt per request, nothing stored.
 *
 * The page sends each of its prompts as its own request, side by side, so a check takes as
 * long as the slowest prompt rather than the sum of them, and no request runs long.
 *
 * Two ceilings, because this is a public endpoint that spends money on every call:
 *   - per IP, in Redis: FREE_AIV_PROMPTS_PER_DAY prompts (the visible "checks a day" limit)
 *   - site-wide, in the database: AI_VISIBILITY_PUBLIC_DAILY_PROMPTS, the cost ceiling
 * The IP check runs first, so one visitor hammering the endpoint uses up their own
 * allowance and never the site's.
 */
export async function POST(req: NextRequest) {
  // Set once a unit of the visitor's allowance is taken. While set, a throw means they spent
  // a prompt and got nothing back, so the catch hands it back.
  let refundQuota: (() => Promise<void>) | undefined

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const brand = typeof body.brand === 'string' ? body.brand.trim() : ''
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().replace(/\s+/g, ' ') : ''
    const domainInput = typeof body.domain === 'string' ? body.domain : ''

    // Validation before the quota, so a typo never costs a visitor one of their prompts.
    if (!brand) throw new AuthError(400, 'Enter the brand name to look for.')
    if (brand.length > MAX_BRAND_CHARS) throw new AuthError(400, 'That brand name is too long.')
    const domain = normalizeDomain(domainInput)
    if (!domain) throw new AuthError(400, 'Enter your website, such as example.com.')
    if (prompt.length < 3) throw new AuthError(400, 'Each prompt needs a few words.')
    if (prompt.length > MAX_PROMPT_CHARS) {
      throw new AuthError(400, `Keep each prompt under ${MAX_PROMPT_CHARS} characters.`)
    }

    const quota = await consumeDailyIpQuota(req, 'ai-visibility', FREE_AIV_PROMPTS_PER_DAY)
    if (quota.unavailable) {
      // No limiter means no way to bound spend on an open endpoint. Refuse rather than serve.
      throw new AuthError(503, 'The free checker is unavailable right now. Please try again shortly.')
    }
    if (!quota.allowed) {
      throw new AuthError(
        429,
        `That's ${FREE_AIV_CHECKS_PER_DAY} free checks today, the daily limit for everyone. ` +
          'It resets at midnight UTC.'
      )
    }
    refundQuota = quota.refund

    try {
      await reserveVendorRequests(VENDOR_DATAFORSEO_AI_PUBLIC, 1, AI_VISIBILITY_PUBLIC_DAILY_PROMPTS)
    } catch (e) {
      if (e instanceof VendorBudgetExceededError) {
        // Our ceiling, not the visitor's limit: say so, and don't count it against them.
        await refundQuota?.()
        refundQuota = undefined
        return apiSuccess({
          capacityReached: true,
          message:
            "Today's free checks are used up across the site. They reset at midnight UTC, " +
            "and this prompt hasn't been counted against your own limit.",
        })
      }
      throw e
    }

    const outcome = await runPrompt(prompt, brand, domain)

    // Both lookups failing is our failure (or the vendor's), not a finding about their site.
    if (outcome.aiOverview === null && outcome.aiMode === null) {
      throw new AuthError(502, 'We could not reach Google for that prompt. Please try it again.')
    }
    refundQuota = undefined

    return apiSuccess({ outcome, domain, remaining: quota.remaining })
  } catch (e) {
    if (refundQuota) await refundQuota()
    await captureServerException(null, e, { route: '/api/public/ai-visibility' })
    return apiError(e)
  }
}
