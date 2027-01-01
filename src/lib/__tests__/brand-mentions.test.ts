// What counts as an AI answer naming a brand. The markdown is the shape of real Google answers
// from the 2027-01-01 Ahrefs scan, hidden U+2060 markers included.
import { expect, it } from 'vitest'
import { countBrandMentions } from '../ai-visibility'

const WJ = '\u2060'
const ref = (n: number) => `[[${n}]](https://ahrefs.com/p${n})`
const count = (text: string, brand = 'Ahrefs') => countBrandMentions(text, brand)

it('does not count the source labels beside a sentence', () => {
  expect(count(`Use a backlink checker.${WJ}Ahrefs +3${ref(1)}${ref(2)}`)).toBe(0)
  expect(count(`Use a backlink checker.${WJ}Ahrefs${ref(1)}`)).toBe(0)
  expect(count(`It is a society.${WJ}African Real Estate Society (Afres)+2${ref(1)}`, 'Afres')).toBe(0)
  expect(count(`Watch it.${WJ}YouTube·Ahrefs +2${ref(1)}`)).toBe(0)
})

it('keeps every word around a label', () => {
  expect(count(`Ahrefs crawls the web.${WJ}Ahrefs +3${ref(1)}${ref(2)} Agencies like Ahrefs.${WJ}PCMag${ref(1)}\n\nTry Ahrefs.`)).toBe(3)
  // The marker with no reference after it is not a label, so nothing is thrown away.
  expect(count(`Some${WJ}thing about Ahrefs.\nNext line ${ref(1)}`)).toBe(1)
})

it('counts a brand named through a link, and nothing from web addresses', () => {
  expect(count(`If you meant the SEO platform, that's [Ahrefs](https://ahrefs.com).${WJ}Ahrefs +1${ref(1)}`)).toBe(1)
  expect(count('See https://ahrefs.com/blog and [this guide](https://ahrefs.com/seo).')).toBe(0)
})

it('does not count image captions or the site name on a result card', () => {
  expect(count('![What is Ahrefs &amp; how it helps](https://img.test/a.png) A guide.')).toBe(0)
  // The title runs straight on from the address. It is a search result, not the answer talking.
  expect(count('![](https://img.test/i.png) Ahrefs·https://ahrefs.com**Ahrefs** —AI Marketing Platform')).toBe(0)
  expect(count('![](https://img.test/i.png) Ahrefs·https://ahrefs.com\n\nAhrefs is an SEO platform.')).toBe(1)
})

it('matches the whole name only, however it is spaced', () => {
  expect(count('ahref, href, Ah Ref and Ahrefsy are not it. AHREFS is.')).toBe(1)
  expect(count('Agency Analytics, agency-analytics and AgencyAnalytics', 'Agency Analytics')).toBe(3)
})
