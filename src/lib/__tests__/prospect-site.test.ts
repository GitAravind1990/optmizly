import { expect, it, vi } from 'vitest'

vi.mock('@/lib/client-finder-ai', () => ({ summarizeProspects: async () => new Map() }))
const page = vi.fn()
vi.mock('@/lib/homepage-seo-check', async orig => ({
  ...(await orig<object>()),
  fetchHomepage: () => page(),
}))

import { analyzeBusiness } from '@/lib/client-finder-scan'
import { assessProspect, bodyState } from '@/lib/homepage-seo-check'
import { isPlaceholderPage, isThirdPartySite, siteMatchesBusiness } from '@/lib/prospect-site'

const words = (n: number) => Array(n).fill('word').join(' ')
const head = (t: string) => `<head><title>${t}</title><meta name="viewport" content="width=device-width"></head>`
const biz = (name: string, website: string, phone?: string) =>
  ({ placeId: 'p', name, website, phone, address: '1 Main St, Austin, TX 78701, USA', hasWebsite: true })

it('makes no claim about a page built by scripts', () => {
  const html = `<html>${head('Ulala Med Spa')}<body><div id="root"></div><script src="/a.js"></script></body></html>`
  const r = assessProspect({ html, finalUrl: 'https://ulala.test/', status: 200, truncated: false })
  expect(r.findings.map(f => f.title)).toEqual(['Page is empty until scripts run'])
  expect(r.unassessed).toContain('h1')
  expect(r.unassessed).not.toContain('content')
})

it('judges only the head of a page it could not finish reading', () => {
  const html = `<html>${head('Victor | Injury Attorney')}<body><p>short</p>`
  const r = assessProspect({ html, finalUrl: 'https://v.test/', status: 200, truncated: true })
  const titles = r.findings.map(f => f.title)
  expect(titles).toContain('Missing meta description')
  expect(titles.join()).not.toMatch(/thin|H1|schema/i)
})

it('still reports a short page that really is short', () => {
  const html = `<html>${head('Joe Smith Plumbing Austin TX')}<body><p>${words(60)}</p><script src="/a.js"></script></body></html>`
  expect(bodyState({ html, truncated: false })).toBe('read')
  const r = assessProspect({ html, finalUrl: 'https://j.test/', status: 200, truncated: false })
  expect(r.findings.map(f => f.title)).toContain('Very thin homepage content')
})

it('knows a page that is not the business’s own site', () => {
  expect(isThirdPartySite('https://www.facebook.com/plumbdoctors')).toBe(true)
  expect(isThirdPartySite('https://balm.simplybook.me/v2/')).toBe(true)
  expect(isThirdPartySite('https://www.minyardcompany.com/')).toBe(false)
  expect(isThirdPartySite('https://netflix.com/')).toBe(false) // ends in x.com, is not x.com
  expect(isPlaceholderPage('<title>Index of /</title>')).toBe(true)
})

it.each([
  ['Plumber Anderson Mill', 'https://thecharlotteplumber.net/', 'Charlotte plumber. Call us', false],
  ['Anderson Electrical Contracting, LLC', 'https://usmapinformation.com/', 'Global Business Directory', false],
  ['Fairway Plumbing, LLC', 'https://fairwayinstallation.com/', 'Trusted plumbers', true],
  ['The Law Office Of Victor Ghaemmaghami,PLLC', 'https://vvglaw.com/', 'Victor V. Ghaemmaghami', true],
  ['ML Firm', 'https://mlfirm.com/', 'Justice', true],
  ["Joe's Dental", 'https://smiles.test/', 'Welcome to Joe’s', true],
])('%s on %s', (name, url, html, expected) => {
  expect(siteMatchesBusiness({ name, address: 'Austin, TX' }, html, url)).toBe(expected)
})

it('accepts a rebranded site that shows the phone number Google has', () => {
  expect(siteMatchesBusiness({ name: 'Zenith Roofing', phone: '(512) 555-0100' }, 'Call +1 512-555-0100', 'https://new.test/')).toBe(true)
})

it('drops a directory page and a Facebook page from the leads', async () => {
  page.mockResolvedValue({ html: `<title>Global Directory</title><p>${words(40)}</p>`, finalUrl: 'https://dir.test/', status: 200, truncated: false })
  expect((await analyzeBusiness(biz('Anderson Electrical', 'https://dir.test/'))).status).toBe('WEBSITE_UNAVAILABLE')
  expect((await analyzeBusiness(biz('Plumb Doctors', 'https://www.facebook.com/x'))).status).toBe('NO_WEBSITE')
})

it('keeps a real weak site as a lead', async () => {
  page.mockResolvedValue({ html: `<title>Home</title><p>Minyard ${words(40)}</p>`, finalUrl: 'https://minyard.test/', status: 200, truncated: false })
  const p = await analyzeBusiness(biz('Minyard Sons Services', 'https://minyard.test/'))
  expect(p.status).toBe('ANALYZED')
  expect(p.opportunityLevel).toBe('High')
})
