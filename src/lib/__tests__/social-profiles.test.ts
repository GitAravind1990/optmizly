import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SOCIAL_PROFILES, organizationNode } from '@/lib/site-schema'

describe('social profiles', () => {
  it('tells Google about exactly the profiles the site links to', () => {
    expect(organizationNode.sameAs).toEqual(SOCIAL_PROFILES.map(p => p.url))
    expect(new Set(organizationNode.sameAs).size).toBe(SOCIAL_PROFILES.length)
  })

  it('leaves no hand-typed profile link on the blog page to drift from the list', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/blog/[slug]/page.tsx'), 'utf8')
    expect(page).toContain('<SocialLinks />')
    expect(page).not.toMatch(/https:\/\/(www\.)?(x|linkedin|instagram|facebook|youtube)\.com\//)
  })
})
