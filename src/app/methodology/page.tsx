import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { buildPageGraph } from '@/lib/site-schema'
import { legalDate } from '@/lib/legal'
import { EEAT_ANALYSED_CHARS } from '@/lib/eeat'
import {
  CONTENT_ANALYSED_CHARS, GRADE_BANDS, METHODOLOGY_UPDATED, SCORE_DIMS, scoreContent,
} from '@/lib/content-score'

/**
 * How the content score and the E-E-A-T score are produced.
 *
 * Every number here is imported from the code that does the scoring. What cannot be imported
 * is the prose about what each tool reads, so check it against /api/analyse, /api/fetch-url
 * and lib/eeat.ts when those change, and move METHODOLOGY_UPDATED with it.
 *
 * The limits are stated as plainly as the method. The arithmetic is ours, but every score going
 * into it is one model's judgment, and the page must not imply a measured formula behind those.
 */
const TITLE = 'How We Score Content and E-E-A-T'
const DESCRIPTION =
  'How Optmizly calculates its content score and E-E-A-T score: what each tool reads, the eight weights, the grade bands, and what the scores cannot tell you.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/methodology' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/methodology', type: 'website' },
}

type DimKey = (typeof SCORE_DIMS)[number]['key']

/** Record, not a lookup with a fallback: a ninth dimension should fail to compile here. */
const DIM_MEANING: Record<DimKey, string> = {
  technical_seo: 'Page basics a crawler needs, such as the canonical URL.',
  on_page_seo: 'Title, meta description and heading structure.',
  entity_optimization: 'Whether the people, products and concepts a reader would expect are named.',
  eeat_signals: 'Signs of experience, expertise, authority and trust, such as a named author and dates.',
  semantic_richness: 'How fully the topic is explained, beyond repeating one phrase.',
  llm_citation_triggers: 'Whether there are clear, self-contained statements an AI assistant could quote.',
  structured_data: 'Schema markup on the page.',
  authority_reinforcement: 'Sources, evidence and references that back up the claims.',
}

/** Made-up inputs, labelled as such on the page. The result is computed, not typed. */
const EXAMPLE_INPUT: Record<DimKey, number> = {
  technical_seo: 80,
  on_page_seo: 75,
  entity_optimization: 60,
  eeat_signals: 50,
  semantic_richness: 70,
  llm_citation_triggers: 55,
  structured_data: 40,
  authority_reinforcement: 45,
}
const EXAMPLE = scoreContent(EXAMPLE_INPUT)!

const SCHEMA = buildPageGraph({
  path: '/methodology',
  name: TITLE,
  datePublished: '2026-12-18',
  dateModified: METHODOLOGY_UPDATED,
  breadcrumb: [{ name: 'Methodology', path: '/methodology' }],
})

const H2 = 'text-2xl font-bold tracking-tight text-slate-900 mb-4'
const H3 = 'text-base font-bold text-slate-900 mt-8 mb-2'
const P = 'mb-4 leading-relaxed text-slate-600'
const A = 'text-blue-600 hover:underline'
const TH = 'py-2 pr-4 text-left font-semibold text-slate-800'
const TD = 'py-2.5 pr-4 align-top text-slate-600'

export default function MethodologyPage() {
  return (
    <div className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SCHEMA }} />
      <PageHeader />

      <main className="mx-auto max-w-2xl px-6 py-16">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-slate-400">
          <Link href="/" className="hover:text-slate-600">Home</Link>
          <span aria-hidden="true"> › </span>
          <span className="text-slate-600">Methodology</span>
        </nav>

        <h1 className="mb-4 text-4xl font-black tracking-tight text-slate-900">
          How We Score Content and <span className="whitespace-nowrap">E-E-A-T</span>
        </h1>
        <p className="mb-4 text-lg leading-relaxed text-slate-600">
          An AI model reads your content and scores each part of it from 0 to 100. For the content
          score, our code then combines eight of those scores using fixed weights. For the E-E-A-T
          score, it takes the average of four. Google publishes neither score.
        </p>
        <p className="mb-14 text-sm text-slate-500">Last updated {legalDate(METHODOLOGY_UPDATED)}</p>

        <section id="content-score" className="mb-16">
          <h2 className={H2}>The content score</h2>
          <p className={P}>This is the score in the Content Analyzer, which needs a free account.</p>

          <h3 className={H3}>What it reads</h3>
          <p className={P}>
            The first {CONTENT_ANALYSED_CHARS.toLocaleString('en-US')} characters of your text. If
            you give it a URL, it also gets a summary of the page&apos;s HTML: title, meta
            description, canonical URL, structured data types, author markup, dates and headings.
          </p>
          <p className={P}>
            If you paste text instead, there is no HTML to read. Technical SEO, on-page SEO,
            structured data and E-E-A-T are then judged on the text alone, so use a URL when the
            page is live.
          </p>

          <h3 className={H3}>The eight dimensions and their weights</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th scope="col" className={TH}>Dimension</th>
                  <th scope="col" className={TH}>What it covers</th>
                  <th scope="col" className={`${TH} pr-0 text-right`}>Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {SCORE_DIMS.map(d => (
                  <tr key={d.key}>
                    <th scope="row" className={`${TD} text-left font-medium text-slate-800`}>{d.label}</th>
                    <td className={TD}>{DIM_MEANING[d.key]}</td>
                    <td className={`${TD} pr-0 text-right tabular-nums`}>{d.weight}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className={H3}>How the overall score is calculated</h3>
          <p className={P}>
            Each dimension&apos;s score is multiplied by its weight, and the results are added up
            and rounded. The weights are our own judgment of what matters. They are not taken from
            Google or fitted to ranking data.
          </p>
          <p className={P}>
            For example, with made-up scores of{' '}
            {SCORE_DIMS.map(d => `${d.label} ${EXAMPLE_INPUT[d.key]}`).join(', ')}, the overall
            score is <strong className="text-slate-900">{EXAMPLE.overall}</strong>, a grade{' '}
            <strong className="text-slate-900">{EXAMPLE.grade}</strong>.
          </p>
          <p className={P}>
            If the model leaves a dimension out, we don&apos;t count it as zero. The analysis is
            rejected and doesn&apos;t use up one of your runs.
          </p>

          <h3 className={H3}>Grades</h3>
          <ul className="mb-4 space-y-1 text-slate-600">
            {GRADE_BANDS.map((b, i) => (
              <li key={b.grade}>
                <strong className="text-slate-900">{b.grade}</strong>: {b.min} to{' '}
                {i === 0 ? 100 : GRADE_BANDS[i - 1].min - 1}
              </li>
            ))}
          </ul>
          <p className={P}>
            Older saved analyses keep their original score, which the model chose itself, so they
            may not match this calculation exactly.
          </p>
        </section>

        <section id="eeat-score" className="mb-16">
          <h2 className={H2}>The E-E-A-T score</h2>
          <p className={P}>
            The <Link href="/tools/eeat" className={A}>free E-E-A-T checker</Link> and the paid
            E-E-A-T Analysis tool use the same method.
          </p>

          <h3 className={H3}>What it reads</h3>
          <p className={P}>
            The first {EEAT_ANALYSED_CHARS.toLocaleString('en-US')} characters of the text you
            submit, and nothing else. It can&apos;t see your author page, schema markup, backlinks
            or reviews. A byline or a list of sources counts only if it is in that text.
          </p>

          <h3 className={H3}>How it scores</h3>
          <p className={P}>
            The model scores Experience, Expertise, Authoritativeness and Trustworthiness from 0 to
            100, gives a reason for each, and suggests five improvements. Our code then averages the
            four, with equal weight, to get the overall score.
          </p>
          <p className={P}>
            The model uses its own judgment, and there is no fixed checklist behind its scores. The
            reasons and suggestions are more useful than the numbers.
          </p>
        </section>

        <section id="limits" className="mb-16">
          <h2 className={H2}>What these scores can&apos;t tell you</h2>
          <ul className="list-disc space-y-3 pl-5 leading-relaxed text-slate-600">
            <li>
              <strong className="text-slate-900">Google&apos;s view of your page.</strong> Google
              says E-E-A-T itself{' '}
              <a
                href="https://developers.google.com/search/docs/fundamentals/creating-helpful-content"
                target="_blank"
                rel="noopener noreferrer"
                className={A}
              >
                isn&apos;t a specific ranking factor
              </a>
              , and it doesn&apos;t publish a content score.
            </li>
            <li>
              <strong className="text-slate-900">Whether you will rank.</strong> Neither score looks
              at your backlinks, your competitors or how strong your domain is.
            </li>
            <li>
              <strong className="text-slate-900">Whether your facts are right.</strong> The model
              judges how well claims are supported on the page. It doesn&apos;t check them.
            </li>
            <li>
              <strong className="text-slate-900">Small differences.</strong> The same text can score
              differently on another run. When we ran one post through the E-E-A-T checker twice, two
              of the four scores moved by 10 points.
            </li>
            <li>
              <strong className="text-slate-900">The end of a long page.</strong> Anything past the
              character limits above isn&apos;t read.
            </li>
          </ul>
        </section>

        <section>
          <h2 className={H2}>Questions about a score</h2>
          <p className={P}>
            If a score looks wrong, <Link href="/contact" className={A}>tell us</Link> which page you
            analysed. For where your content is sent and what we store, see the{' '}
            <Link href="/privacy" className={A}>Privacy Policy</Link>.
          </p>
        </section>
      </main>
    </div>
  )
}
