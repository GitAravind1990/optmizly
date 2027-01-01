'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import posthog from 'posthog-js'
import { SignedIn, SignedOut } from './clerk-provider'
import { priceToNumber, rememberCheckout } from '@/lib/ad-checkout'
import { readRef } from '@/lib/referral'
import { readAffonsoReferral } from '@/lib/affonso'
import { PRICING_FAQ, PRICING_UPDATED } from '@/lib/pricing-faq'
import { isCouponEligibleProduct, isOfferProduct } from '@/lib/dodo-products'
import { isPlausibleCode, readPendingCode, savePendingCode } from '@/lib/pending-code'
import { OFFER_APPLIED_EVENT } from '@/lib/events'
import { OFFER_CODE } from '@/lib/offers'

const T = {
  sans: "'Switzer', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace",
  blue: '#0000FF',
  blueMid: '#3B5BFF',
  cyan: '#4DEEFF',
  ink: '#0B1120',
  ink900: '#070B16',
  body: '#4B5563',
  muted: '#8A93A3',
  line: '#E8EBF0',
  line2: '#F0F2F6',
  good: '#10B981',
  grad: 'linear-gradient(118deg, #0000FF 0%, #3B5BFF 45%, #4DEEFF 100%)',
}

/**
 * Three tiers, read left to right.
 *
 * `audience` is the compromise-effect half of this: a visitor comparing three prices with
 * no idea who each is for defaults to the cheapest. Naming the buyer on each card turns the
 * question from "how little can I spend" into "which one am I", which is the question that
 * has a correct answer. Pro is `featured` — the middle option, and the one most people
 * comparing the three should land on.
 *
 * `anchor` states the usage difference in plain arithmetic rather than leaving three
 * numbers to be compared in the reader's head. Both are copy, not pricing: the prices,
 * limits and product ids below are unchanged.
 */
const plans = [
  {
    name: 'Free',
    audience: 'For one site you want to understand',
    price: '$0',
    period: '/forever',
    anchor: '3 analyses a month, no card',
    tagline: 'For trying AI search optimization on one site.',
    color: 'gray',
    featured: false,
    features: [
      // Was "AI SEO audit (1 project)". There is no project anywhere in the product -- the
      // phrase appeared once, here -- and SEO Audit is the name of an Agency-only tool, so
      // the free plan's first line promised a tool $49 unlocks. Name what FREE really grants,
      // which is PLAN_TOOLS.FREE: 'analyse' and 'onpage'.
      'Content Analyzer & On-Page SEO — both free tools',
      'SEO + GEO + AEO scores',
      '3 analyses / month',
      '8-dimension content score',
      'Community support',
    ],
    cta: 'Start Free',
    signedOutHref: '/signup',
    signedInHref: '/dashboard',
  },
  {
    name: 'Starter',
    audience: 'For one site you have outgrown the free plan on',
    price: '$9',
    period: '/mo',
    anchor: 'All 12 tools, 15 analyses a month',
    tagline: 'The full toolset, sized for one site.',
    color: 'gray',
    featured: false,
    /**
     * Starter and Pro now differ only in volume. The allowance is stated in the same breath
     * as the toolset because the heavier tools spend 2-3 units per run — someone reading
     * "12 tools" alone would plan for 15 runs and get five.
     */
    features: [
      'Everything in Free, plus:',
      'All 12 tools — the same set as Pro',
      '15 analyses / month (5× the Free plan)',
      // Not "Analysis history kept": /api/history gates on nothing but a signed-in user, so
      // free accounts already have it and this sold an upgrade to something they have. The
      // weighting is the fact a prospect actually needs to read 15 correctly.
      'Data-heavy tools count as 2–3 analyses',
      'Email support',
    ],
    cta: 'Get Starter',
    signedOutHref: '/signup',
    checkoutProductId: process.env.NEXT_PUBLIC_DODO_STARTER_PRODUCT_ID,
    annualProductId: process.env.NEXT_PUBLIC_DODO_STARTER_ANNUAL_PRODUCT_ID,
    annualPrice: '$90',
    annualPeriod: '/yr',
  },
  {
    name: 'Pro',
    audience: 'For marketers optimizing every week',
    price: '$19',
    period: '/mo',
    anchor: 'The same 12 tools, 50 analyses a month',
    tagline: 'For growth teams optimizing across every search surface.',
    color: 'blue',
    featured: true,
    /**
     * Pro is a volume tier now, not an access tier — Starter sees the same 12 tools. The
     * features list leads with the allowance for that reason; repeating the tool names here
     * would read as an unlock that Starter customers already have.
     */
    features: [
      'Everything in Starter, plus:',
      '50 analyses / month — 3× Starter',
      'Data-heavy tools count as 2–3 analyses',
      'Enough headroom to run the full set weekly',
      'Priority support',
    ],
    cta: 'Get Pro',
    signedOutHref: '/signup',
    checkoutProductId: process.env.NEXT_PUBLIC_DODO_PRO_PRODUCT_ID,
    annualProductId: process.env.NEXT_PUBLIC_DODO_PRO_ANNUAL_PRODUCT_ID,
    annualPrice: '$190',
    annualPeriod: '/yr',
  },
  {
    name: 'Agency',
    audience: 'For agencies managing several clients',
    price: '$49',
    period: '/mo',
    anchor: '200 analyses a month, plus client reporting and prospecting',
    tagline: 'For agencies & brands running search at scale.',
    color: 'amber',
    featured: false,
    features: [
      'Everything in Pro, plus:',
      '200 analyses / month (data-heavy tools count as 2–3)',
      'SEO Client Finder — find local businesses to pitch',
      '2 team seats — invite a colleague into the same account',
      'AI Visibility — whether Google’s AI answers name you, and who they name instead',
      'Cite Tracker — monitor citations in AI answers over time',
      'Local SEO Suite (4 tools)',
      'Multi-Location SEO — per-location rank tracking',
      'SERP Competitor Audit',
      'Topical Authority Mapper',
      'AI Performance Fixer',
    ],
    cta: 'Get Agency',
    signedOutHref: '/signup',
    checkoutProductId: process.env.NEXT_PUBLIC_DODO_AGENCY_PRODUCT_ID,
    // Annual billing exists only on Agency. Absent until the product is configured, and the
    // toggle simply does not render - so an unset variable degrades to today's behaviour
    // rather than to a broken checkout.
    annualProductId: process.env.NEXT_PUBLIC_DODO_AGENCY_ANNUAL_PRODUCT_ID,
    annualPrice: '$490',
    annualPeriod: '/yr',
  },
  {
    name: 'Agency Plus',
    audience: 'For agencies past ten clients',
    price: '$99',
    period: '/mo',
    anchor: 'Unlimited clients, 5 seats, 500 analyses a month',
    tagline: 'For agencies running search for a full book of clients.',
    color: 'amber',
    featured: false,
    features: [
      'Everything in Agency, plus:',
      'Unlimited client projects, instead of 10',
      '5 team seats — a whole team in one account',
      '500 analyses / month',
      '10 prospect searches / day',
      'Priority support',
    ],
    cta: 'Get Agency Plus',
    signedOutHref: '/signup',
    checkoutProductId: process.env.NEXT_PUBLIC_DODO_AGENCY_PLUS_PRODUCT_ID,
    annualProductId: process.env.NEXT_PUBLIC_DODO_AGENCY_PLUS_ANNUAL_PRODUCT_ID,
    annualPrice: '$990',
    annualPeriod: '/yr',
  },
]

/**
 * What a year costs against twelve months of the monthly price, as "$98".
 *
 * Derived rather than written down, so it cannot contradict the two prices sitting beside
 * it on the same card — a hard-coded "save 17%" is exactly the claim that survives a
 * repricing and becomes false.
 */
function annualSaving(monthly: string, annual: string): string {
  const m = Number(monthly.replace(/[^0-9.]/g, ''))
  const a = Number(annual.replace(/[^0-9.]/g, ''))
  if (!m || !a) return ''
  return `$${Math.round(m * 12 - a)}`
}

function CheckoutButton({ productId, price, cta, featured, couponEligible, planName, isAnnual, initialCoupon }: {
  productId: string
  /** The price printed on this card, e.g. "$190". */
  price?: string
  cta: string
  featured: boolean
  /** True for the two agency annual products, the only ones a code may be used on. */
  couponEligible?: boolean
  /** A code the visitor arrived with, from the URL or from before they signed up. */
  initialCoupon?: string | null
  planName: string
  isAnnual: boolean
}) {
  const [loading, setLoading] = useState(false)
  /**
   * Prefilled from the code the visitor arrived with, and shown rather than hidden behind the
   * toggle. Someone who followed a launch link has been promised a discount; making them find
   * a collapsed "Have a code?" link and retype a word from two pages ago is how that promise
   * quietly goes unredeemed.
   */
  const [coupon, setCoupon] = useState(initialCoupon ?? '')
  const [showCoupon, setShowCoupon] = useState(!!initialCoupon)

  // The code can arrive after this component mounts: the pricing page reads it in an effect.
  useEffect(() => {
    if (!initialCoupon) return
    setCoupon(prev => prev || initialCoupon)
    setShowCoupon(true)
  }, [initialCoupon])
  const [error, setError] = useState('')

  async function handleCheckout() {
    setLoading(true)
    setError('')
    const affonsoReferral = readAffonsoReferral()
    // Client-side counterpart to the server's checkout_started. Fired before the request
    // so a plan chosen but never reached — a refused code, a network failure — still
    // appears in the funnel rather than vanishing.
    posthog.capture('pricing_plan_selected', {
      plan: planName.toUpperCase(),
      billing: isAnnual ? 'annual' : 'monthly',
      signed_in: true,
    })
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The code is only ever sent for the eligible product. The server checks this again
        // rather than trusting it - see isCouponEligibleProduct - because this is a browser.
        body: JSON.stringify({
          productId,
          ...(couponEligible && coupon.trim() ? { couponCode: coupon.trim() } : {}),
          // Read at click time rather than on mount: the visitor may have arrived through a
          // partner link on an earlier page in the same session.
          ...(readRef() ? { ref: readRef() } : {}),
          ...(affonsoReferral ? { affonsoReferral } : {}),
        }),
      })
      const data = await res.json()
      if (data.url) {
        if (data.checkout) rememberCheckout({ ...data.checkout, value: priceToNumber(price) })
        window.location.href = data.url
        return
      }
      // Previously this branch did nothing at all: a rejected checkout left the button idle
      // with no explanation. It matters more now, because refusing a code is a 400 with a
      // message the buyer needs to read.
      setError(data.error ?? 'Could not start checkout. Please try again.')
    } catch {
      setError('Could not start checkout. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <button
        onClick={handleCheckout}
        disabled={loading}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          width: '100%', height: 46, borderRadius: 12, cursor: 'pointer',
          fontFamily: T.sans, fontSize: 15, fontWeight: 600, letterSpacing: -0.2,
          background: featured ? T.grad : '#fff',
          color: featured ? '#fff' : T.ink,
          boxShadow: featured
            ? '0 8px 24px -8px rgba(0,0,255,0.45), inset 0 1px 0 rgba(255,255,255,0.2)'
            : '0 1px 3px rgba(11,17,32,0.08)',
          border: featured ? '1px solid transparent' : `1px solid ${T.line}`,
          opacity: loading ? 0.6 : 1,
        }}
      >
        {loading ? 'Redirecting…' : cta} {!loading && '→'}
      </button>
      {couponEligible && (
        <div style={{ marginTop: 10 }}>
          {!showCoupon ? (
            <button
              onClick={() => setShowCoupon(true)}
              style={{
                display: 'block', width: '100%', padding: '4px 0',
                background: 'none', border: 'none', cursor: 'pointer',
                fontFamily: T.sans, fontSize: 13, fontWeight: 500,
                color: featured ? 'rgba(255,255,255,0.6)' : T.muted,
              }}
            >
              Have a code?
            </button>
          ) : (
            <input
              value={coupon}
              onChange={e => setCoupon(e.target.value.toUpperCase())}
              placeholder="Discount code"
              autoFocus
              style={{
                width: '100%', height: 40, borderRadius: 10, padding: '0 12px',
                fontFamily: T.sans, fontSize: 14, letterSpacing: 0.5,
                border: `1px solid ${T.line}`, background: '#fff', color: T.ink,
              }}
            />
          )}
        </div>
      )}

      {error && (
        <p style={{
          margin: '10px 0 0', fontFamily: T.sans, fontSize: 13, lineHeight: 1.4,
          color: featured ? '#FCA5A5' : '#DC2626',
        }}>{error}</p>
      )}
    </div>
  )
}

/**
 * `headingAs` exists because this section is the whole of /pricing but only a slice of the
 * homepage. On /pricing it was the page's first heading and it was an h2, so the page shipped
 * with no h1 at all — the strongest single on-page signal of what a page is about, missing from
 * the page that has to convert. The homepage already has its own h1, so promoting this
 * unconditionally would give that page two.
 *
 * Only the tag changes: every size, weight and margin below is set explicitly in `style`, so an
 * h1 and an h2 render identically here.
 */
export function PagePricing({
  headingAs: Heading = 'h2',
  /**
   * The FAQ below is billing-specific and belongs to /pricing.
   *
   * The homepage embeds this whole component and then renders its own product FAQ
   * immediately after, so a visitor met two accordions back to back — billing questions
   * first, which is the wrong order for someone still deciding what the product is. Worse,
   * only the second one has FAQPage structured data behind it (that lives in the page files,
   * not here), so the first was invisible to the schema describing the page.
   *
   * The two or three billing questions worth asking a first-time visitor now live in
   * HOME_FAQS, pulled from PRICING_FAQ by reference rather than copied.
   */
  showFaq = true,
}: { headingAs?: 'h1' | 'h2'; showFaq?: boolean } = {}) {
  // The two subsection headings below sit one level under the headline, so they have to move
  // with it rather than being fixed at h3. Promoting the headline alone left /pricing jumping
  // h1 -> h3, which the readiness audit flags as a heading skip — a smaller fault than the
  // missing h1 it replaced, but one introduced by the fix for it.
  const SubHeading = Heading === 'h1' ? 'h2' : 'h3'
  // Only Agency has an annual option, so one flag covers the page. Defaults to monthly so
  // the advertised headline price stays the one people already know.
  const [annualBilling, setAnnualBilling] = useState(false)

  /**
   * A discount code arriving in the URL — /pricing?code=LAUNCH — which is how a launch
   * link, the offer modal and the emails all hand one over.
   *
   * Remembered as well as used, because the only field that accepts it lives inside the
   * signed-in checkout: a visitor who follows that link has to create an account first, and
   * without this they come back to a page that has forgotten why they were here. Read from
   * window.location rather than useSearchParams, which would need a Suspense boundary around
   * this component on the statically rendered pages that embed it.
   */
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    const incoming = new URLSearchParams(window.location.search).get('code')?.toUpperCase()
    if (incoming && isPlausibleCode(incoming)) {
      savePendingCode(incoming)
      setCode(incoming)
      posthog.capture('pricing_code_arrived', { code: incoming })
      return
    }
    // Nothing in the URL: pick up whatever a previous visit stored, which is the journey back
    // from signup.
    setCode(readPendingCode())
  }, [])

  /**
   * The offer modal, when it opens on this page, hands the code over by event rather than by
   * navigating to the URL we are already on — the effect above runs once on mount and would
   * never see it. Separate effect so the two paths cannot interfere.
   */
  useEffect(() => {
    const apply = (e: Event) => {
      const incoming = (e as CustomEvent<string>).detail?.toUpperCase()
      if (incoming && isPlausibleCode(incoming)) setCode(incoming)
    }
    window.addEventListener(OFFER_APPLIED_EVENT, apply)
    return () => window.removeEventListener(OFFER_APPLIED_EVENT, apply)
  }, [])

  // Launch-offer availability, read from Dodo's own redemption count. Null while it
  // loads, and stays null if the code does not exist - the banner simply never appears
  // rather than showing a placeholder number.
  const [spots, setSpots] = useState<{
    remaining: number | null; limit: number | null; soldOut: boolean; percentOff: number | null
  } | null>(null)
  useEffect(() => {
    if (!OFFER_CODE) return
    fetch('/api/offer-spots')
      .then(r => r.json())
      .then(d => { if (d?.configured && typeof d.remaining === 'number') setSpots(d) })
      .catch(() => { /* a scarcity claim we cannot verify is one we do not make */ })
  }, [])

  // Wider than the 1200 the prose sections use. Five cards inside 1200 left each one
  // 210px, where "SEO Client Finder — find local businesses to pitch" wrapped to three
  // lines. 1360 with a tighter gutter gives ~250px, which is the difference between a
  // feature reading as a phrase and reading as a column of fragments.
  return (
    <section id="pricing" style={{ maxWidth: 1360, margin: '0 auto', padding: 'clamp(64px,8vw,120px) clamp(20px,4vw,32px)' }}>
      {/* Section head */}
      <div style={{ textAlign: 'center', maxWidth: 720, margin: '0 auto' }}>
        <div style={{
          fontFamily: T.mono, fontSize: 12, fontWeight: 500, letterSpacing: 1,
          textTransform: 'uppercase', marginBottom: 16, color: T.blue,
        }}>Pricing</div>
        <Heading style={{
          fontFamily: T.sans, fontSize: 'clamp(30px, 3.8vw, 46px)',
          fontWeight: 600, letterSpacing: -1.8, lineHeight: 1.05, color: T.ink, margin: 0,
        }}>Start free. Scale as you rank.</Heading>
        <p style={{
          fontFamily: T.sans, fontSize: 18, lineHeight: 1.55, color: T.body, marginTop: 18,
        }}>
          Every plan optimizes for Google, AI overviews, and answer engines. No API keys needed.
        </p>
      </div>

      {/* One switch for the whole table, not one per card.
          There used to be a toggle inside each plan that had an annual product — four of
          them once Starter and Agency Plus gained one — all driving the same piece of
          state. Clicking "Annual" on Starter silently changed every other card, which reads
          as a bug because the control looks per-plan and behaves globally. It is global, so
          it is now drawn that way: one control, above the cards, that visibly governs all
          of them. */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 32, flexWrap: 'wrap' }}>
        <div role="group" aria-label="Billing period" style={{
          display: 'inline-flex', gap: 4, padding: 4,
          background: T.line2, borderRadius: 12, border: `1px solid ${T.line}`,
        }}>
          {([['monthly', 'Monthly'], ['annual', 'Annual']] as const).map(([key, label]) => {
            const active = (key === 'annual') === annualBilling
            return (
              <button
                key={key}
                onClick={() => setAnnualBilling(key === 'annual')}
                aria-pressed={active}
                style={{
                  padding: '0 20px', height: 38, borderRadius: 9, cursor: 'pointer',
                  fontFamily: T.sans, fontSize: 14, fontWeight: 600,
                  background: active ? '#fff' : 'transparent',
                  color: active ? T.ink : T.muted,
                  border: active ? `1px solid ${T.line}` : '1px solid transparent',
                  boxShadow: active ? '0 1px 2px rgba(11,17,32,0.06)' : 'none',
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
        <span style={{
          fontFamily: T.sans, fontSize: 13, fontWeight: 600,
          color: '#0E7C55', background: '#ECFDF5',
          border: '1px solid #A7F3D0', borderRadius: 999, padding: '5px 12px',
        }}>
          Save 17% · 2 months free
        </span>
      </div>

      {/* Currency and tax, stated where the prices are.
          The plans are priced in USD in Dodo — Starter is 900 USD cents, not 900 of anything
          else — but Dodo is merchant of record and localises the checkout: an Indian card sees
          roughly 100 INR to the dollar, well off the market rate, and 18% GST added on top of
          that. Measured at a real test checkout: a $9 plan presented as ₹900.01 + ₹162 GST.
          None of that is wrong, and none of it was said anywhere, so the first time a visitor
          met it was the payment page. */}
      <p style={{
        fontFamily: T.sans, fontSize: 13, color: T.muted, textAlign: 'center',
        maxWidth: 620, margin: '14px auto 0', lineHeight: 1.5,
      }}>
        Prices are in US dollars. Local sales tax is added at checkout where your country
        charges it, and a card in another currency is converted by our payment provider. The
        checkout page shows the exact amount before you pay.
      </p>

      <style>{`
        @media (max-width: 639px) {
          .pricing-card-featured { transform: none !important; }
        }

        /* Explicit column counts rather than auto-fit.
           With four plans, 'repeat(auto-fit, minmax(280px, 1fr))' could not fit a fourth
           column inside this section — 4x280 plus three 22px gaps is 1186px against a
           1136px content box — so it silently wrapped to 3 + 1 and left an orphan card on
           its own row. auto-fit also has no way to express "never 3", which is the actual
           requirement: 4, then 2x2, then stacked. */
        /* Five plans, so some width always shows a remainder — the aim is the least ugly
           one. Three across gives 3+2, which reads as two rows; two across gives 2+2+1 and
           leaves a card alone. So the 3-column band is deliberately wide (900–1279px) and
           2 columns only takes over below that, where three cards would be too narrow to
           read. Measured: 1024px was landing on 2 columns and orphaning the fifth card. */
        .pricing-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
        @media (max-width: 1279px) { .pricing-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
        @media (max-width: 899px)  { .pricing-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (max-width: 639px)  { .pricing-grid { grid-template-columns: minmax(0, 1fr); } }

        /* Four across leaves each card ~267px, where 32px of padding either side eats a
           quarter of the width. Roomier again as soon as there are only two columns. */
        .pricing-card { padding: 26px; }
        /* Roomier once there are at most two columns, where cards are wide again. Tied to
           the same 900px boundary as the grid so padding and column count never disagree. */
        @media (max-width: 899px) { .pricing-card { padding: 32px; } }

        /* Reserved heights, so the price row and the CTA land on the same line in all five
           cards. Sized for the worst wrap at five columns and released once the cards are
           wide enough that these strings fit on fewer lines — holding three lines open on a
           350px card would just be a gap. */
        .pricing-audience { min-height: 36px; }
        .pricing-anchor   { min-height: 38px; }
        /* One line, held open whether or not this plan has an annual price. */
        .pricing-saving   { min-height: 18px; }
        @media (max-width: 1279px) {
          .pricing-audience { min-height: 20px; }
          .pricing-anchor   { min-height: 38px; }
        }
        @media (max-width: 899px) {
          .pricing-audience { min-height: 0; }
          .pricing-anchor   { min-height: 0; }
        }

      `}</style>

      {/* Cards */}
      {/* `stretch`, not `start`. With five tiers the feature lists run from five items to
          nine, so start-aligned cards ended up between 654px and 1020px tall and the row
          had a ragged bottom edge. Stretching makes every card the height of the tallest,
          which is what makes a price table read as one object rather than five. */}
      <div className="pricing-grid" style={{
        display: 'grid', gap: 18, marginTop: 60, alignItems: 'stretch',
      }}>
        {plans.map((p) => {
        // True only for the Agency card, and only when its annual product is configured.
        const isAnnual = !!p.annualProductId && annualBilling
        return (
          <div key={p.name} className={`pricing-card${p.featured ? ' pricing-card-featured' : ''}`} style={{
            // Padding lives in CSS, not here, because it now varies with column count and an
            // inline value would outrank the media query trying to change it.
            borderRadius: 24, position: 'relative', overflow: 'hidden',
            background: p.featured ? T.ink900 : '#fff',
            color: p.featured ? '#fff' : T.ink,
            border: p.featured ? '1px solid transparent' : `1px solid ${T.line}`,
            boxShadow: p.featured
              ? '0 30px 64px -22px rgba(0,0,255,0.45)'
              : '0 2px 10px rgba(11,17,32,0.04)',
            transform: p.featured ? 'translateY(-10px)' : 'none',
          }}>
            {/* Featured bg glow */}
            {p.featured && (
              <>
                <div style={{
                  position: 'absolute', inset: 0,
                  background: 'radial-gradient(120% 80% at 100% 0%, rgba(77,238,255,0.14), transparent 60%)',
                  pointerEvents: 'none',
                }} />
                <div style={{
                  position: 'absolute', top: 24, right: 24,
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  background: T.grad, color: '#fff',
                  fontSize: 11, fontWeight: 600, letterSpacing: 0.3,
                  padding: '5px 11px', borderRadius: 999,
                }}>★ MOST POPULAR</div>
              </>
            )}

            <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column' }}>
              <div style={{
                fontSize: 15, fontWeight: 600, marginBottom: 4,
                color: p.featured ? '#fff' : T.ink, fontFamily: T.sans,
              }}>{p.name}</div>
              {/* Fixed height so the price sits on the same line across all five cards.
                  "For agencies managing several clients" wraps to two lines at five columns
                  while "For marketers optimizing every week" takes one, and without this
                  every card below started at a different offset. */}
              <div className="pricing-audience" style={{
                fontSize: 13, marginBottom: 16, fontFamily: T.sans, lineHeight: 1.4,
                color: p.featured ? 'rgba(255,255,255,0.62)' : T.muted,
              }}>{p.audience}</div>

              <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginBottom: 10 }}>
                <span style={{
                  fontFamily: T.sans, fontSize: 52, fontWeight: 600, letterSpacing: -2.4, lineHeight: 1,
                  color: p.featured ? '#fff' : (p.color === 'amber' ? '#D97706' : T.ink),
                }}>{/* Free and Starter have no annual product, so on the annual toggle they
                      keep showing their real monthly price rather than rendering `undefined`. */}
                  {(isAnnual ? p.annualPrice : p.price) ?? p.price}</span>
                <span style={{
                  fontSize: 16,
                  color: p.featured ? 'rgba(255,255,255,0.6)' : T.muted,
                }}>{(isAnnual ? p.annualPeriod : p.period) ?? p.period}</span>
              </div>

              {/* What that price buys, stated rather than left to be worked out from three
                  numbers in three cards. */}
              {/* Reserves three lines. At five columns these run from one line ("3 analyses
                  a month, no card") to three, and that difference alone put the five CTA
                  buttons at five different heights. */}
              <div className="pricing-anchor" style={{
                fontSize: 13, fontWeight: 500, marginBottom: 14, lineHeight: 1.45,
                fontFamily: T.sans,
                color: p.featured ? T.cyan : (p.color === 'amber' ? '#D97706' : T.body),
              }}>{p.anchor}</div>


              {/* What choosing annual actually saves, on the card whose price just changed.
                  The headline "$490 /yr" is a bigger number than "$49 /mo", so without this
                  the discount reads as a price rise. */}
              {/* Always rendered, so Free — which has no annual price — does not sit a line
                  shorter than the rest and pull its button out of the row. */}
              <div className="pricing-saving" style={{
                marginBottom: 14, fontFamily: T.sans, fontSize: 12.5, fontWeight: 600,
                color: p.featured ? T.cyan : '#0E7C55',
              }}>
                {annualBilling && p.annualPrice
                  ? `Save ${annualSaving(p.price, p.annualPrice)} a year · 2 months free`
                  : ' '}
              </div>

              {/* `tagline` is deliberately not rendered.
                  It said the same thing as `audience` in different words — "For one site you
                  want to understand" above "For trying AI search optimization on one site" —
                  and at five columns each was wrapping to three lines. Two paragraphs of the
                  same idea is what was pushing the CTAs to five different heights. The field
                  is kept on the data so the wording is not lost if a use for it appears. */}

              {/* CTA button */}
              <SignedOut>
                <Link
                  /* Come back to pricing after signing up, not to the dashboard: the code and
                     the plan they had chosen are both on this page. /auth-redirect allows
                     /pricing precisely for this. */
                  href={code && p.signedOutHref === '/signup'
                    ? `/signup?redirect_url=${encodeURIComponent(`/pricing?code=${code}`)}`
                    : p.signedOutHref}
                  onClick={() => posthog.capture('pricing_plan_selected', {
                    plan: p.name.toUpperCase(),
                    billing: isAnnual ? 'annual' : 'monthly',
                    signed_in: false,
                  })}
                  style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  width: '100%', height: 46, borderRadius: 12,
                  fontFamily: T.sans, fontSize: 15, fontWeight: 600, letterSpacing: -0.2,
                  textDecoration: 'none',
                  background: p.featured ? T.grad : (p.color === 'amber' ? 'linear-gradient(135deg, #F59E0B, #D97706)' : '#fff'),
                  color: p.featured || p.color === 'amber' ? '#fff' : T.ink,
                  boxShadow: p.featured
                    ? '0 8px 24px -8px rgba(0,0,255,0.45), inset 0 1px 0 rgba(255,255,255,0.2)'
                    : '0 1px 3px rgba(11,17,32,0.08)',
                  border: p.featured || p.color === 'amber' ? '1px solid transparent' : `1px solid ${T.line}`,
                }}>
                  {p.cta} →
                </Link>
              </SignedOut>
              <SignedIn>
                {/* Resolve the id for the *selected* billing period before deciding whether
                    a checkout is possible. Starter is monthly-only, so on the annual toggle
                    it has no product to buy — the old `annualProductId!` assertion would have
                    handed checkout `undefined` and failed at the payment provider instead of
                    here. Falling through to the dashboard link is the same safe branch an
                    unconfigured product already uses. */}
                {(isAnnual ? p.annualProductId : p.checkoutProductId) ? (
                  <CheckoutButton
                    productId={(isAnnual ? p.annualProductId : p.checkoutProductId)!}
                    price={isAnnual ? p.annualPrice : p.price}
                    cta={p.cta}
                    featured={p.featured ?? false}
                    couponEligible={isCouponEligibleProduct(isAnnual ? p.annualProductId : p.checkoutProductId)}
                    initialCoupon={code}
                    planName={p.name}
                    isAnnual={isAnnual}
                  />
                ) : (
                  <Link href="/dashboard" style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                    width: '100%', height: 46, borderRadius: 12,
                    fontFamily: T.sans, fontSize: 15, fontWeight: 600,
                    textDecoration: 'none',
                    background: '#fff', color: T.ink,
                    border: `1px solid ${T.line}`,
                  }}>
                    Open Dashboard →
                  </Link>
                )}
              </SignedIn>

              {/* Launch-offer availability. Shown wherever the code can be used, which is now
                  every paid plan on either billing period - a scarcity line on a plan the code
                  cannot be used on would be noise, which is why it is still a predicate rather
                  than always-on.

                  The places are shared across every card, not N each: /api/offer-spots reads
                  Dodo's redemption count on the discount itself, and there is one discount.
                  Every card showing the same number is therefore correct, and they all fall to
                  zero together.

                  Sits BELOW the button, not above it. Above, it appeared on one card in one
                  billing mode and pushed that card's CTA ~44px lower than the other four,
                  breaking the row the rest of this layout works to keep. Below, it is still
                  next to the action it qualifies and costs nothing to the alignment. */}
              {isOfferProduct(isAnnual ? p.annualProductId : p.checkoutProductId) && spots && (
                <div style={{
                  marginTop: 12, padding: '8px 12px', borderRadius: 10,
                  fontFamily: T.sans, fontSize: 13, fontWeight: 600,
                  background: p.featured ? 'rgba(255,255,255,0.14)' : '#FFF7ED',
                  color: p.featured ? '#fff' : '#B45309',
                  border: `1px solid ${p.featured ? 'rgba(255,255,255,0.24)' : '#FDE68A'}`,
                }}>
                  {/* The rate, not just the scarcity. These cards carried "N places left" and
                      never said what the offer was worth, so the one number a visitor needs to
                      decide was the one missing. It comes from Dodo via /api/offer-spots, like
                      the count beside it — never typed in here, because it is the figure that
                      ends up on their invoice. Omitted entirely if the read did not return it. */}
                  {spots.soldOut
                    ? 'Launch offer: all places taken'
                    : spots.percentOff !== null
                      ? `Launch offer: ${spots.percentOff}% off · ${spots.remaining} of ${spots.limit} places left`
                      : `Launch offer: ${spots.remaining} of ${spots.limit} places left`}
                </div>
              )}

              {/* Features */}
              <div style={{
                marginTop: 28, paddingTop: 26,
                borderTop: `1px solid ${p.featured ? 'rgba(255,255,255,0.14)' : T.line2}`,
              }}>
                {p.features.map((f, i) => {
                  const isHeader = f.endsWith('plus:')
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'flex-start', gap: 11,
                      fontSize: 14, lineHeight: 1.45, marginBottom: 14,
                      color: isHeader
                        ? (p.featured ? 'rgba(255,255,255,0.5)' : T.muted)
                        : (p.featured ? 'rgba(255,255,255,0.9)' : T.ink),
                      fontWeight: isHeader ? 500 : 400,
                      fontFamily: T.sans,
                    }}>
                      {!isHeader && (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
                          stroke={p.featured ? T.cyan : T.blue}
                          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                          style={{ flexShrink: 0, marginTop: 1 }}>
                          <path d="M5 12l5 5L20 7" />
                        </svg>
                      )}
                      <span>{f}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )})}
      </div>

      <div style={{
        textAlign: 'center', marginTop: 36,
        fontSize: 14, fontWeight: 600, color: T.muted, fontFamily: T.sans,
      }}>
        Cancel anytime · No contract · Free plan needs no card
      </div>

      {/* ── FEATURE COMPARISON TABLE ── */}
      <div style={{ marginTop: 80 }}>
        <SubHeading style={{
          fontFamily: T.sans, fontSize: 'clamp(22px, 3vw, 30px)',
          fontWeight: 700, letterSpacing: -1, color: T.ink,
          textAlign: 'center', margin: '0 0 40px',
        }}>
          Compare all features
        </SubHeading>
        <div style={{ overflowX: 'auto' }}>
          {/* Raised again with the fifth plan column — six columns at 720 crushed the
              feature labels to two words a line. The wrapper above scrolls horizontally, so
              a wider minimum costs nothing on a phone. */}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: T.sans, fontSize: 14, minWidth: 860 }}>
            <thead>
              <tr>
                <th style={{ padding: '14px 16px', textAlign: 'left', color: T.muted, fontWeight: 600, fontSize: 13, borderBottom: `2px solid ${T.line}`, width: '34%' }}>Feature</th>
                {/* Pro stays the highlighted column, but it is index 2 now that Starter sits
                    between Free and Pro. The old `i === 1` would have highlighted Starter. */}
                {['Free', 'Starter', 'Pro', 'Agency', 'Agency Plus'].map((plan, i) => (
                  <th key={plan} style={{
                    padding: '14px 16px', textAlign: 'center', fontWeight: 700,
                    borderBottom: `2px solid ${T.line}`, fontSize: 14,
                    color: i === 2 ? T.blue : T.ink,
                  }}>{plan}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row, i) => (
                row.type === 'category'
                  ? (
                    <tr key={i} style={{ background: T.line2 }}>
                      <td colSpan={6} style={{
                        padding: '8px 16px', fontSize: 11, fontWeight: 700,
                        letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted,
                      }}>{row.label}</td>
                    </tr>
                  ) : (
                    <tr key={i} style={{ borderBottom: `1px solid ${T.line2}` }}>
                      <td style={{ padding: '13px 16px', color: T.ink }}>{row.label}</td>
                      {/* `row.starter ?? row.pro` — Starter carries Pro's tool set, so Pro is
                          the correct default; see COMPARISON_ROWS. Column indices shifted by
                          one, so Pro's accent is ci === 2, not 1. */}
                      {[row.free, row.starter ?? row.pro, row.pro, row.agency, row.agencyPlus ?? row.agency].map((val, ci) => (
                        <td key={ci} style={{ padding: '13px 16px', textAlign: 'center' }}>
                          {val === true
                            ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={ci === 2 ? T.blue : T.good} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block' }}><path d="M5 12l5 5L20 7"/></svg>
                            : val === false
                            ? <span style={{ color: T.muted, fontSize: 18, lineHeight: 1 }}>—</span>
                            : <span style={{ fontWeight: 600, color: ci === 2 ? T.blue : T.ink }}>{val}</span>
                          }
                        </td>
                      ))}
                    </tr>
                  )
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── FAQ ── */}
      {showFaq && (
      <div style={{ marginTop: 80, maxWidth: 720, margin: '80px auto 0' }}>
        <SubHeading style={{
          fontFamily: T.sans, fontSize: 'clamp(22px, 3vw, 30px)',
          fontWeight: 700, letterSpacing: -1, color: T.ink,
          textAlign: 'center', margin: '0 0 40px',
        }}>
          Frequently asked questions
        </SubHeading>
        {/* One level below whatever the section heading resolved to, so /pricing renders
            h1 -> h2 -> h3 and the homepage h2 -> h3 -> h4. Neither skips. */}
        <FaqAccordion headingAs={SubHeading === 'h2' ? 'h3' : 'h4'} />
        <p style={{
          marginTop: 24, textAlign: 'center',
          fontFamily: T.sans, fontSize: 13, color: T.muted,
        }}>
          Plans and prices last reviewed{' '}
          <time dateTime={PRICING_UPDATED}>
            {new Date(`${PRICING_UPDATED}T00:00:00Z`).toLocaleDateString('en-GB', {
              day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
            })}
          </time>.
        </p>
      </div>
      )}
    </section>
  )
}

/**
 * `starter` is optional and falls back to **`pro`** when omitted.
 *
 * It used to fall back to `free`, which was correct while Starter was the Free tool set with
 * a bigger allowance. Starter now carries the identical tool set to Pro and differs only in
 * volume, so `pro` is the value that stays true on its own — and a tool added to Pro reaches
 * the Starter column without anyone remembering to. Only the rows that genuinely differ
 * (allowance, support) carry an explicit `starter`.
 *
 * `agencyPlus` works the same way and defaults to `agency`. Agency Plus has the identical
 * tool set — it sells volume, unlimited clients and seats — so only the four rows measuring
 * those carry a value of their own.
 */
const COMPARISON_ROWS: Array<
  | { type: 'category'; label: string }
  | { type: 'row'; label: string; free: boolean | string; starter?: boolean | string; pro: boolean | string; agency: boolean | string; agencyPlus?: boolean | string }
> = [
  { type: 'category', label: 'Usage limits' },
  { type: 'row', label: 'Analyses / month', free: '3', starter: '15', pro: '50', agency: '200', agencyPlus: '500' },
  { type: 'category', label: 'Content & SEO' },
  { type: 'row', label: '8-dimension content score', free: true, pro: true, agency: true },
  { type: 'row', label: 'SEO, GEO & AEO scores', free: true, pro: true, agency: true },
  { type: 'row', label: 'Content Optimizer & Rewriter', free: false, pro: true, agency: true },
  { type: 'row', label: 'E-E-A-T deep analysis', free: false, pro: true, agency: true },
  { type: 'row', label: 'Content Gap Finder', free: false, pro: true, agency: true },
  { type: 'row', label: 'Relevant Backlinks finder', free: false, pro: true, agency: true },
  { type: 'category', label: 'AI visibility' },
  { type: 'row', label: 'AI Ranking Engine', free: false, pro: true, agency: true },
  { type: 'row', label: 'AI Citation Plan (with AI query coverage)', free: false, pro: true, agency: true },
  { type: 'row', label: 'AI Visibility scan', free: false, pro: false, agency: true },
  { type: 'row', label: 'Cite Tracker', free: false, pro: false, agency: true },
  { type: 'category', label: 'Agency tools' },
  { type: 'row', label: 'SEO Client Finder', free: false, pro: false, agency: '5 searches / day', agencyPlus: '10 searches / day' },
  { type: 'row', label: 'Client projects', free: false, pro: false, agency: '10', agencyPlus: 'Unlimited' },
  { type: 'row', label: 'Team seats', free: '1', pro: '1', agency: '2', agencyPlus: '5' },
  { type: 'row', label: 'SERP Competitor Audit', free: false, pro: false, agency: true },
  { type: 'row', label: 'Topical Authority Mapper', free: false, pro: false, agency: true },
  { type: 'row', label: 'Local SEO Suite (4 tools)', free: false, pro: false, agency: true },
  { type: 'row', label: 'Multi-Location SEO', free: false, pro: false, agency: true },
  { type: 'row', label: 'AI Performance Fixer', free: false, pro: false, agency: true },
  { type: 'category', label: 'Support' },
  { type: 'row', label: 'Support', free: 'Community', starter: 'Email', pro: 'Priority', agency: 'Priority' },
]

/**
 * Every question is a real heading, and every answer is in the HTML whether or not it is open.
 *
 * Both were scoring faults in our own readiness audit and neither was only a scoring fault.
 * The questions were `<span>`s inside buttons, so the page selling AEO had zero question-style
 * headings; the answers were unmounted until clicked, so the FAQPage markup above described
 * eight answers a crawler could not find one of. Collapsing with CSS keeps them in the markup.
 */
function FaqAccordion({ headingAs: QHeading }: { headingAs: 'h3' | 'h4' }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div style={{ border: `1px solid ${T.line}`, borderRadius: 16, overflow: 'hidden' }}>
      {PRICING_FAQ.map((faq, i) => (
        <div key={faq.q} style={{ borderBottom: i < PRICING_FAQ.length - 1 ? `1px solid ${T.line}` : 'none' }}>
          <QHeading style={{ margin: 0, fontSize: 'inherit', fontWeight: 'inherit' }}>
            <button
              onClick={() => setOpen(open === i ? null : i)}
              aria-expanded={open === i}
              aria-controls={`pricing-faq-${i}`}
              style={{
                width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                gap: 16, padding: '18px 22px', background: 'none', border: 'none', cursor: 'pointer',
                textAlign: 'left', fontFamily: T.sans, fontSize: 15, fontWeight: 600,
                color: T.ink, lineHeight: 1.4,
              }}
            >
              <span>{faq.q}</span>
              {/* Decorative: aria-expanded on the button already announces the state, and a
                  screen reader reading "plus" after every question is noise. */}
              <span aria-hidden="true" style={{
                flexShrink: 0, width: 22, height: 22, borderRadius: '50%',
                background: open === i ? T.blue : T.line2,
                color: open === i ? '#fff' : T.muted,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 16, fontWeight: 400, lineHeight: 1, transition: 'background 0.15s',
              }}>
                {open === i ? '−' : '+'}
              </span>
            </button>
          </QHeading>
          {/* 0fr -> 1fr rather than a mount/unmount: the answer stays in the served HTML at
              every state, which is the whole point of the change. */}
          <div
            id={`pricing-faq-${i}`}
            style={{
              display: 'grid',
              gridTemplateRows: open === i ? '1fr' : '0fr',
              transition: 'grid-template-rows 0.2s ease',
            }}
          >
            <div style={{ overflow: 'hidden' }}>
              <div style={{
                padding: '0 22px 18px',
                fontFamily: T.sans, fontSize: 14, color: T.body, lineHeight: 1.65,
              }}>
                {faq.a}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
