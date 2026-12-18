'use client'

import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { scrubAuditUrl } from '@/lib/analytics-scrub'

/** A client component only because `beforeSend` is a function, which the server layout
 *  cannot pass across the boundary. */
const beforeSend = <E extends { url: string }>(event: E): E => ({ ...event, url: scrubAuditUrl(event.url) })

export function VercelAnalytics() {
  return (
    <>
      <Analytics beforeSend={beforeSend} />
      <SpeedInsights beforeSend={beforeSend} />
    </>
  )
}
