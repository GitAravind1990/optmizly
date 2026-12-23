import { describe, it, expect } from 'vitest'
import { organicHost } from '../dataforseo'

// Shapes copied from a real DataForSEO organic response, 2026-12-23 ("content score", US).
const goto = 'https://google.com/goto?url=CAESggEBxCJF16mgpnKgGmOeY'

describe('organicHost', () => {
  it('reads the real site from the breadcrumb when Google wrapped the result', () => {
    expect(organicHost({ domain: 'google.com', url: goto, breadcrumb: 'https://docs.surferseo.com › Surfer › Tool Guide', website_name: 'surferseo.com' })).toBe('docs.surferseo.com')
    expect(organicHost({ domain: 'google.com', url: goto, breadcrumb: 'https://www.seoreviewtools.com › seo-content-score-ch...', website_name: 'SEO Review Tools' })).toBe('seoreviewtools.com')
    expect(organicHost({ domain: 'google.com', url: goto, breadcrumb: 'https://contentscore.co', website_name: 'Content Score' })).toBe('contentscore.co')
  })

  it('falls back to website_name only when it is a domain', () => {
    expect(organicHost({ domain: 'google.com', url: goto, breadcrumb: null, website_name: 'scorecontent.com' })).toBe('scorecontent.com')
    expect(organicHost({ domain: 'google.com', url: goto, breadcrumb: 'Yoast › research', website_name: 'Yoast' })).toBe('')
  })

  it('never reports a wrapped result as google.com', () => {
    expect(organicHost({ domain: 'google.com', url: goto })).toBe('')
  })

  it('keeps the domain of unwrapped results, including Google\'s own pages', () => {
    expect(organicHost({ domain: 'search.google.com', url: 'https://search.google.com/search-console/about' })).toBe('search.google.com')
    expect(organicHost({ domain: 'www.optmizly.com', url: 'https://www.optmizly.com/blog/x' })).toBe('optmizly.com')
  })
})
