'use client'

import posthog from 'posthog-js'
import { PostHogProvider } from 'posthog-js/react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, Suspense } from 'react'
import { hasAnalyticsConsent } from '@/lib/analytics-consent'
import { clearPostHogStorage, startPostHog, usePostHogReady } from '@/lib/posthog-client'

// At module load rather than in an effect, so a returning visitor who has already accepted is
// covered before any page's own effects capture something.
if (typeof window !== 'undefined') {
  if (hasAnalyticsConsent()) startPostHog()
  else clearPostHogStorage()
}

// Tracks route changes for SPA navigation — must be in Suspense (useSearchParams).
// `ready` turning true sends the pageview for the page the visitor accepted on.
function PageviewTracker() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const ready = usePostHogReady()

  useEffect(() => {
    if (!ready) return
    const qs = searchParams.toString()
    posthog.capture('$pageview', {
      $current_url: window.location.origin + pathname + (qs ? `?${qs}` : ''),
    })
  }, [ready, pathname, searchParams])

  return null
}

export function PHProvider({ children }: { children: React.ReactNode }) {
  return (
    <PostHogProvider client={posthog}>
      <Suspense>
        <PageviewTracker />
      </Suspense>
      {children}
    </PostHogProvider>
  )
}
