import { useEffect, useState } from 'react'
import posthog from 'posthog-js'
import { hasAnalyticsConsent, onConsentChange } from '@/lib/analytics-consent'
import { scrubAuditUrl, scrubDeep } from '@/lib/analytics-scrub'

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY
const ATTRIBUTION = ['utm_source', 'utm_medium', 'utm_campaign', 'ref']

/** The query string this page load arrived with. Held in memory, not stored, until the visitor
 *  accepts: by then they may have clicked through to a page without it. */
const landingSearch = typeof window === 'undefined' ? '' : window.location.search

let started = false

/**
 * Starts PostHog, once, and only with consent. Until then every posthog.capture() elsewhere in
 * the app does nothing: posthog-js ignores calls made before init.
 */
export function startPostHog(): boolean {
  if (started) return true
  if (!KEY || !hasAnalyticsConsent()) return false
  started = true

  // Kept for signup_completed, which fires after Clerk's redirects have dropped the query.
  try {
    const params = new URLSearchParams(landingSearch)
    for (const k of ATTRIBUTION) {
      const v = params.get(k)
      if (v) sessionStorage.setItem(`ph_${k}`, v)
    }
  } catch {
    // Attribution is a nicety; never worth failing over.
  }

  posthog.init(KEY, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com',
    capture_pageview: false,   // PageviewTracker handles SPA navigation
    capture_pageleave: true,
    capture_exceptions: true,  // auto-captures unhandled JS errors + promise rejections
    respect_dnt: true,
    before_send: event => {
      // A loaded library cannot be unloaded, so if consent is cleared mid-visit it goes quiet.
      if (!event || !hasAnalyticsConsent()) return null
      // Drops the audited address from every event. Recordings are skipped here and scrubbed by
      // the hook below instead: a snapshot is the whole DOM, too much to walk on each flush.
      return event.event === '$snapshot' ? event : scrubDeep(event)
    },
    session_recording: {
      maskAllInputs: true,     // masks passwords, card fields, emails by default
      // The recorder passes page URLs through this too, not only network requests.
      maskCapturedNetworkRequestFn: request => ({
        ...request,
        name: request.name ? scrubAuditUrl(request.name) : request.name,
      }),
    },
  })
  return true
}

/**
 * Removes what PostHog left behind for someone who has not accepted. Before this gate existed it
 * stored an id for every visitor, including the ones who pressed Decline.
 */
export function clearPostHogStorage(): void {
  if (!KEY || started) return
  const name = `ph_${KEY}_posthog`
  try {
    localStorage.removeItem(name)
    sessionStorage.removeItem(name)
    for (const k of ATTRIBUTION) sessionStorage.removeItem(`ph_${k}`)
    sessionStorage.removeItem(`ph_${KEY}_window_id`)
    sessionStorage.removeItem(`ph_${KEY}_primary_window_exists`)
  } catch {
    // Storage blocked, so there is nothing in it.
  }
  // Set on the registrable domain, so try each parent as well as the host itself.
  const parts = window.location.hostname.split('.')
  const domains = parts.map((_, i) => `; domain=.${parts.slice(i).join('.')}`)
  for (const d of ['', ...domains]) document.cookie = `${name}=; path=/; max-age=0${d}`
}

/**
 * Forgets a signed-in user after they sign out. Does nothing for a visitor who was never
 * identified: reset() gives them a new id, which on every page load counted one person as
 * several and cut the visit that carried the ad's utm_campaign off from the signup after it.
 */
export function forgetSignedOutUser(): void {
  if (posthog.get_property('$user_id')) posthog.reset()
}

/** True once PostHog is running. Effects that call it wait for this. */
export function usePostHogReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const sync = () => setReady(startPostHog())
    sync()
    return onConsentChange(sync)
  }, [])
  return ready
}
