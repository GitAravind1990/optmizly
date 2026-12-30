import { afterEach, describe, expect, it, vi } from 'vitest'
import { conversionTarget, parseAdsId, parseGtmId } from '../google-ads'

describe('conversionTarget', () => {
  it('joins a valid id and label', () => {
    expect(conversionTarget('AW-123456789', 'AbC-D_efG-h12_34-567')).toBe('AW-123456789/AbC-D_efG-h12_34-567')
    expect(conversionTarget(' AW-123456789 ', ' AbCdEfGh ')).toBe('AW-123456789/AbCdEfGh')
  })

  it('is off when either half is missing or wrong', () => {
    for (const id of [undefined, '', '123456789', 'G-ABC1234567', "AW-1234567');alert(1)//"]) {
      expect(parseAdsId(id)).toBeNull()
      expect(conversionTarget(id, 'AbCdEfGh')).toBeNull()
    }
    // The whole send_to pasted into the label field is the likeliest mistake.
    for (const label of [undefined, '', 'AW-123456789/AbCdEfGh']) {
      expect(conversionTarget('AW-123456789', label)).toBeNull()
    }
  })
})

/** A fresh copy of the module in a pretend browser, since it reads its env at import. */
async function inBrowser(storage: Record<string, string>, search = '', gtm = '') {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_ADS_ID', 'AW-123456789')
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL', 'SignupLabel')
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_ADS_FREE_TOOL_LABEL', '')
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_ADS_SUBSCRIPTION_LABEL', 'PaidLabel')
  vi.stubEnv('NEXT_PUBLIC_GTM_ID', gtm)
  const scripts: { src?: string }[] = []
  const win = {
    location: { search },
    localStorage: { getItem: (k: string) => storage[k] ?? null },
    dataLayer: undefined as unknown as ArrayLike<unknown>[],
  }
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', {
    createElement: () => ({}),
    head: { appendChild: (s: { src?: string }) => scripts.push(s) },
  })
  return { ads: await import('../google-ads'), scripts, win }
}

const BOTH = { cookie_consent: 'accepted', cookie_consent_ads: 'accepted' }

describe('consent', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('contacts Google for nobody who has not accepted', async () => {
    const notAgreed: Record<string, string>[] = [
      {},
      { cookie_consent: 'declined', cookie_consent_ads: 'declined' },
      // Accepted while the banner mentioned analytics only.
      { cookie_consent: 'accepted' },
    ]
    for (const storage of notAgreed) {
      const { ads, scripts, win } = await inBrowser(storage)
      expect(ads.trackAdConversion('signup')).toBe(false)
      expect(scripts).toHaveLength(0)
      expect(win.dataLayer).toBeUndefined()
    }
  })

  it('lists a visitor for remarketing only after the banner that asks for it', async () => {
    const yes = await inBrowser({ ...BOTH, cookie_consent_remarketing: 'accepted' })
    yes.ads.startGoogleAds()
    expect(yes.win.dataLayer[0][2]).toMatchObject({ ad_personalization: 'granted' })
    expect(yes.win.dataLayer[1][1]).toEqual({ allow_ad_personalization_signals: true })

    // Accepted the older banner: measured as before, not listed, until they answer again.
    const storage: Record<string, string> = { ...BOTH }
    const { ads, win } = await inBrowser(storage)
    ads.startGoogleAds()
    expect(win.dataLayer[0][2]).toMatchObject({ ad_personalization: 'denied' })
    storage.cookie_consent_remarketing = 'accepted'
    ads.startGoogleAds()
    expect(Array.from(win.dataLayer[3])).toEqual(['consent', 'update', { ad_personalization: 'granted' }])
    Object.keys(storage).forEach(k => { storage[k] = 'declined' })
    expect(ads.startGoogleAds()).toBe(false)
    expect(Array.from(win.dataLayer[5])).toEqual(['consent', 'update', { ad_personalization: 'denied' }])
  })

  it('stays off on a page carrying an audited address', async () => {
    const { ads, scripts } = await inBrowser(BOTH, '?url=https%3A%2F%2Fsecret.example')
    expect(ads.startGoogleAds()).toBe(false)
    expect(scripts).toHaveLength(0)
  })

  it('loads once, and sets consent before anything else', async () => {
    const { ads, scripts, win } = await inBrowser(BOTH, '?gclid=abc')
    expect(ads.trackAdConversion('signup')).toBe(true)
    expect(ads.trackAdConversion('signup')).toBe(true)
    expect(scripts.map(s => s.src)).toEqual(['https://www.googletagmanager.com/gtm.js?id=AW-123456789'])
    expect(win.dataLayer.map(a => a[0])).toEqual(['consent', 'set', 'js', 'event', 'event'])
    expect(win.dataLayer[0][2]).toMatchObject({ ad_storage: 'granted', ad_personalization: 'denied' })
    expect(win.dataLayer[3][2]).toEqual({ send_to: 'AW-123456789/SignupLabel' })
  })

  it('sends the price with a paid plan, and nothing that names the buyer', async () => {
    const { ads, win } = await inBrowser(BOTH)
    expect(ads.trackAdConversion('subscription', 190)).toBe(true)
    expect(ads.trackAdConversion('subscription', 0)).toBe(true)
    expect(win.dataLayer[3][2]).toEqual({ send_to: 'AW-123456789/PaidLabel', value: 190, currency: 'USD' })
    expect(win.dataLayer[4][2]).toEqual({ send_to: 'AW-123456789/PaidLabel' })
  })

  it('loads Tag Manager after consent is set, and gives it a named event of its own', async () => {
    const { ads, scripts, win } = await inBrowser(BOTH, '', 'GTM-ABC1234')
    expect(ads.trackAdConversion('subscription', 19)).toBe(true)
    expect(scripts.map(s => s.src?.split('id=')[1])).toEqual(['AW-123456789', 'GTM-ABC1234'])
    expect(win.dataLayer[0][0]).toBe('consent')
    const named = win.dataLayer.filter(e => 'event' in e) as unknown as { event: string }[]
    expect(named.map(e => e.event)).toEqual(['gtm.js', 'optmizly_subscription'])
    expect(named[1]).toEqual({ event: 'optmizly_subscription', value: 19, currency: 'USD' })
    // One Ads conversion, not one from each container.
    expect(win.dataLayer.filter(e => e[1] === 'conversion')).toHaveLength(1)
  })

  it('leaves Tag Manager off without consent, or with an id that is not one', async () => {
    const { ads, scripts } = await inBrowser({}, '', 'GTM-ABC1234')
    expect(ads.startGoogleAds()).toBe(false)
    expect(scripts).toHaveLength(0)
    for (const id of [undefined, '', 'AW-123456789', 'GTM-abc', "GTM-ABC1');x"]) expect(parseGtmId(id)).toBeNull()
  })

  it('skips a conversion whose label is not set', async () => {
    const { ads } = await inBrowser(BOTH)
    expect(ads.trackAdConversion('free_tool')).toBe(false)
  })
})
