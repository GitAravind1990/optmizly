'use client'

import { useEffect, useState } from 'react'
import { useUser } from '@clerk/nextjs'
import { onConsentChange } from '@/lib/analytics-consent'
import { startGoogleAds, trackAdConversion } from '@/lib/google-ads'

/** Loads the Google Ads tag once the visitor accepts cookies, on whichever page that happens. */
export function GoogleAds() {
  useEffect(() => {
    startGoogleAds()
    return onConsentChange(() => { startGoogleAds() })
  }, [])
  return null
}

/** Long enough to cover email verification and a slow redirect, short enough that an existing
 *  customer signing in on a new device is never counted as a new account. */
const NEW_ACCOUNT_MS = 15 * 60 * 1000

/** Reports a new account, once. Needs Clerk context, so it is mounted only where Clerk is. */
export function AdSignupConversion() {
  const { user, isLoaded, isSignedIn } = useUser()
  const [consentTick, setConsentTick] = useState(0)

  useEffect(() => onConsentChange(() => setConsentTick(t => t + 1)), [])

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !user?.createdAt) return
    if (Date.now() - new Date(user.createdAt).getTime() > NEW_ACCOUNT_MS) return
    const key = `gads_signup_${user.id}`
    try {
      if (localStorage.getItem(key)) return
      // Marked only when it was sent, so accepting cookies a minute later still counts.
      if (trackAdConversion('signup')) localStorage.setItem(key, '1')
    } catch {
      // Storage blocked, which also means no recorded consent, so there is nothing to send.
    }
  }, [isLoaded, isSignedIn, user, consentTick])

  return null
}
