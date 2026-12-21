import { describe, expect, it } from 'vitest'
import {
  FREE_AIV_CHECKS_PER_DAY,
  FREE_AIV_LIMIT_LABEL,
  FREE_AIV_PROMPTS_PER_CHECK,
  FREE_AIV_PROMPTS_PER_DAY,
  examplePrompts,
  normalizeDomain,
} from '../free-ai-visibility'
import { AI_VISIBILITY_PUBLIC_DAILY_PROMPTS } from '../vendor-budget'

describe('normalizeDomain', () => {
  it('reduces what people type to the host a citation is matched against', () => {
    expect(normalizeDomain('example.com')).toBe('example.com')
    expect(normalizeDomain('https://www.Example.com/pricing?x=1')).toBe('example.com')
    expect(normalizeDomain('  WWW.example.co.uk/  ')).toBe('example.co.uk')
    expect(normalizeDomain('http://shop.example.com:8080/a')).toBe('shop.example.com')
  })

  it('refuses things that are not a public hostname', () => {
    for (const bad of ['', 'localhost', 'acme', 'not a domain.com', 'a.b', 'exa_mple.com']) {
      expect(normalizeDomain(bad)).toBeNull()
    }
  })
})

describe('examplePrompts', () => {
  it('fills one prompt per slot, with the brand in each', () => {
    const p = examplePrompts('Acme')
    expect(p).toHaveLength(FREE_AIV_PROMPTS_PER_CHECK)
    for (const x of p) expect(x).toContain('Acme')
  })

  it('never produces an empty prompt when the brand is blank', () => {
    for (const x of examplePrompts('  ')) expect(x.trim().length).toBeGreaterThan(3)
  })
})

describe('limits', () => {
  it('meters prompts, so the per-IP allowance is checks times prompts', () => {
    expect(FREE_AIV_PROMPTS_PER_DAY).toBe(FREE_AIV_CHECKS_PER_DAY * FREE_AIV_PROMPTS_PER_CHECK)
    expect(FREE_AIV_LIMIT_LABEL).toBe(`${FREE_AIV_CHECKS_PER_DAY} checks a day`)
  })

  it('keeps the site-wide ceiling at the approved ~$2.25 a day', () => {
    // 2026-12-21: 300 prompts at ~$0.0075. Raising it is a spend decision, not a refactor.
    expect(AI_VISIBILITY_PUBLIC_DAILY_PROMPTS).toBe(300)
  })
})
