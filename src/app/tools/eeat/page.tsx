import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { PublicEeat } from './client'
import { ProductHuntBadge } from '@/components/product-hunt-badge'
import { buildPageGraph, ORG_ID } from '@/lib/site-schema'
import { legalDate } from '@/lib/legal'
import { EEAT_ANALYSED_CHARS } from '@/lib/eeat'
import { TOOL_COUNT } from '@/lib/tools'

const TITLE = 'Free E-E-A-T Checker: Score Your Content'
const DESCRIPTION =
  'Paste your page into this free E-E-A-T checker to score its Experience, Expertise, Authoritativeness and Trustworthiness, and see what to fix first. No signup.'
const URL = 'https://optmizly.com/tools/eeat'
const CHARS = EEAT_ANALYSED_CHARS.toLocaleString('en-US')

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: URL, type: 'website' },
}

/** Move PAGE_UPDATED when the content of this page changes. */
const PAGE_PUBLISHED = '2026-08-17'
const PAGE_UPDATED = '2026-12-21'

/** Rendered on the page and in the FAQPage markup from this one list, so they always match. */
const FAQ = [
  {
    q: 'Is this Google\'s actual E-E-A-T score?',
    a: 'No, and no tool can give you one. Google doesn\'t publish an E-E-A-T score, and it says E-E-A-T itself isn\'t a specific ranking factor. This checker gives you our own estimate, so you can see which of the four signals is weakest in your text.',
  },
  {
    q: 'What do the four E-E-A-T letters mean?',
    a: 'Experience is first-hand involvement with the subject. Expertise is knowledge and depth. Authoritativeness is being recognised as a source worth citing. Trustworthiness covers accuracy and transparency. Google added the extra E, for Experience, in December 2022.',
  },
  {
    q: 'What is a good E-E-A-T score?',
    a: 'There is no official standard. In this tool, 70 or above is shown in green and below 40 in red. The weakest of the four scores, and the reason given for it, will tell you more than the overall number.',
  },
  {
    q: 'Is the E-E-A-T checker really free?',
    a: 'Yes. You get five analyses a day, with no account and no card. It is the same analysis the paid tool runs.',
  },
  {
    q: 'Is my content stored?',
    a: `We don't save the text you paste or your result. The first ${CHARS} characters are sent to our AI provider to produce the score, and we don't use them to train a model. We keep a count of requests from your IP address to enforce the daily limit, and it expires within 26 hours.`,
  },
]

/**
 * A real run, not an illustration: the live post /blog/eeat-guide-for-seo through this tool
 * twice on 2026-12-18. The overall is averaged from the rows, as the tool does. Replace it only with another real run, and change the date with it.
 */
const EXAMPLE = {
  date: '2026-12-18',
  rows: [
    { label: 'Experience', runs: [60, 50], finding: 'No first-hand examples or evidence.' },
    { label: 'Expertise', runs: [55, 55], finding: 'No credentials beyond a founder title.' },
    { label: 'Authoritativeness', runs: [50, 60], finding: 'No outside references or endorsements.' },
    { label: 'Trustworthiness', runs: [55, 55], finding: 'No sources, contact details or privacy policy.' },
  ],
}

const exampleOverall = (run: 0 | 1) =>
  Math.round(EXAMPLE.rows.reduce((sum, r) => sum + r.runs[run], 0) / EXAMPLE.rows.length)

const SCHEMA_JSON = buildPageGraph({
  path: '/tools/eeat',
  name: TITLE,
  datePublished: PAGE_PUBLISHED,
  dateModified: PAGE_UPDATED,
  extra: [
    {
      '@type': 'WebApplication',
      '@id': `${URL}#app`,
      name: 'E-E-A-T Checker',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any',
      url: URL,
      description:
        'Scores page content against the four E-E-A-T signals (Experience, Expertise, Authoritativeness and Trustworthiness) and returns specific improvements.',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@id': ORG_ID },
    },
    {
      '@type': 'FAQPage',
      '@id': `${URL}#faq`,
      mainEntity: FAQ.map(({ q, a }) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ],
})

const H2 = 'text-2xl font-bold tracking-tight text-slate-900 mb-4'
const P = 'mb-4 leading-relaxed text-slate-600'
const A = 'text-blue-600 hover:underline'
const TERM = 'font-semibold text-slate-900'
const CELL = 'py-2.5 pr-4 align-top'

export default function PublicEeatPage() {
  return (
    <div className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SCHEMA_JSON }} />
      <PageHeader />

      <div className="mx-auto max-w-4xl px-6 py-14">
        <div className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-black text-slate-900 tracking-tight">
            Free <span className="whitespace-nowrap">E-E-A-T</span> Checker
          </h1>
          <p className="mt-4 text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed">
            Paste a page and see how it scores on Experience, Expertise, Authoritativeness and
            Trustworthiness, and what to fix first. No signup.
          </p>
        </div>

        <PublicEeat />

        <div className="mx-auto mt-20 max-w-2xl space-y-14">
          <section>
            <h2 className={H2}>What this E-E-A-T checker looks at</h2>
            <p className={P}>
              An AI model reads the first {CHARS} characters of your text and scores it from 0 to 100
              on each of the four signals:
            </p>
            <dl className="mb-4 space-y-3 leading-relaxed text-slate-600">
              <div>
                <dt className={TERM}>Experience</dt>
                <dd>Have you done the thing you&apos;re writing about? Your own results, photos, tests and mistakes all count.</dd>
              </div>
              <div>
                <dt className={TERM}>Expertise</dt>
                <dd>Do you know the subject? This shows in correct detail, and in who the author is.</dd>
              </div>
              <div>
                <dt className={TERM}>Authoritativeness</dt>
                <dd>Would others treat you as a source? References, quotes and recognition help here.</dd>
              </div>
              <div>
                <dt className={TERM}>Trustworthiness</dt>
                <dd>Can a reader check what you say? Look for sources, dates, and a clear line between fact and opinion.</dd>
              </div>
            </dl>
            <p className={P}>
              The model uses its own judgment, not a fixed checklist.{' '}
              <Link href="/methodology#eeat-score" className={A}>How we score E-E-A-T</Link> explains
              the method in full. To score a page by hand with fixed rules, use our{' '}
              <Link href="/blog/eeat-score" className={A}>E-E-A-T score rubric</Link>.
            </p>
          </section>

          <section>
            <h2 className={H2}>How to read your results</h2>
            <p className={P}>
              Start with the lowest of the four scores and read the reason beside it. That is usually
              your best first fix. The five suggestions at the end cover the whole text.
            </p>
            <p className={P}>
              The overall score is the average of the four, so it can hide one weak area. If you want to compare two versions of a page, run
              each one more than once.
            </p>
          </section>

          <section>
            <h2 className={H2}>Example report: one of our own posts</h2>
            <p className={P}>
              On {legalDate(EXAMPLE.date)} we ran our{' '}
              <Link href="/blog/eeat-guide-for-seo" className={A}>guide to E-E-A-T</Link> through this
              checker twice, without changing a word. A guide to E-E-A-T should do well, and ours
              didn&apos;t.
            </p>
            <div className="mb-4 overflow-x-auto">
              <table className="w-full text-sm text-slate-600">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-800">
                    <th scope="col" className={CELL}>Signal</th>
                    <th scope="col" className={CELL}>Run 1</th>
                    <th scope="col" className={CELL}>Run 2</th>
                    <th scope="col" className={CELL}>Main reason given</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {EXAMPLE.rows.map(r => (
                    <tr key={r.label}>
                      <th scope="row" className={`${CELL} text-left font-medium text-slate-800`}>{r.label}</th>
                      <td className={`${CELL} tabular-nums`}>{r.runs[0]}</td>
                      <td className={`${CELL} tabular-nums`}>{r.runs[1]}</td>
                      <td className={CELL}>{r.finding}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className={`${CELL} text-left font-bold text-slate-900`}>Overall</th>
                    <td className={`${CELL} font-bold tabular-nums text-slate-900`}>{exampleOverall(0)}</td>
                    <td className={`${CELL} font-bold tabular-nums text-slate-900`}>{exampleOverall(1)}</td>
                    <td className={CELL} />
                  </tr>
                </tbody>
              </table>
            </div>
            <p className={P}>
              <strong className={TERM}>What it got right.</strong> The opening makes several claims
              about Google without linking a source, and it says nothing about what the author has
              done. Both are fair, and both are on our list to fix.
            </p>
            <p className={P}>
              <strong className={TERM}>What it couldn&apos;t know.</strong> It marked the post down
              for having no contact details or privacy policy. Our site has both, but they
              aren&apos;t in the text we pasted.
            </p>
            <p className={P}>
              <strong className={TERM}>What moved.</strong> Two scores changed by 10 points between
              runs, in opposite directions, so the overall stayed the same. The weaknesses it named stayed much the same, which is why the reasons matter
              more than the numbers.
            </p>
          </section>

          <section>
            <h2 className={H2}>How to fix a low score</h2>
            <ul className="mb-4 list-disc space-y-3 pl-5 leading-relaxed text-slate-600">
              <li><strong className={TERM}>Low Experience:</strong> add something only you could have written, such as a result, a photo or a mistake you made. If you haven&apos;t done it yourself, quote someone who has.</li>
              <li><strong className={TERM}>Low Expertise:</strong> name the author and say why they&apos;re qualified. Replace general advice with the specific steps or numbers behind it.</li>
              <li><strong className={TERM}>Low Authoritativeness:</strong> link to primary sources. Being cited by others matters too, but that takes time and can&apos;t be added in an edit.</li>
              <li><strong className={TERM}>Low Trustworthiness:</strong> put a source next to each important claim, date the page, and say what you don&apos;t know.</li>
            </ul>
            {/* TODO(link: B2) /blog/eeat-checklist, once published */}
            <p className={P}>
              Don&apos;t add credentials or experience you don&apos;t have. For more detail, see{' '}
              <Link href="/blog/eeat-guide-for-seo" className={A}>
                how to improve your E-E-A-T
              </Link>.
            </p>
          </section>

          <section>
            <h2 className={H2}>What this checker can&apos;t judge</h2>
            <ul className="list-disc space-y-3 pl-5 leading-relaxed text-slate-600">
              <li><strong className={TERM}>Your reputation.</strong> It can&apos;t see reviews, press coverage or who links to you.</li>
              <li><strong className={TERM}>The rest of your site.</strong> It reads only the text you paste, so paste the byline and sources too if they come early on the page.</li>
              <li><strong className={TERM}>Whether you&apos;re telling the truth.</strong> It sees that a claim has a source. It doesn&apos;t open the source.</li>
              <li><strong className={TERM}>Anything past {CHARS} characters.</strong> For a long page, run the sections separately.</li>
            </ul>
          </section>

          <section>
            <h2 className={H2}>Frequently asked questions</h2>
            <div className="space-y-6">
              {FAQ.map(({ q, a }) => (
                <div key={q}>
                  <h3 className="mb-1.5 font-bold text-slate-900">{q}</h3>
                  <p className="leading-relaxed text-slate-600">{a}</p>
                </div>
              ))}
            </div>
          </section>

          <p className="text-sm text-slate-500">
            Built by Aravindraj, who runs Optmizly alone (<Link href="/about" className={A}>about</Link>).
            Last updated {legalDate(PAGE_UPDATED)}.
          </p>
        </div>

        <div className="mt-14 rounded-2xl border border-slate-200 p-6">
          <h2 className="text-sm font-bold text-slate-800 mb-3">Our other free tools</h2>
          <ul className="space-y-2 text-sm">
            {[
              ['/tools/ai-visibility-checker', 'AI Search Visibility Checker', 'do Google’s AI answers name or cite you?'],
              ['/tools/ai-search-readiness', 'AI Search Readiness Audit', 'can AI search engines reach and read your page?'],
              ['/tools/ai-regex', 'AI Regex Generator', 'filter SEO data without writing the pattern yourself.'],
              ['/tools/find-clients', 'Find Your Next SEO Client', 'local businesses whose sites have fixable SEO problems.'],
            ].map(([href, name, what]) => (
              <li key={href}>
                <Link href={href} className={`${A} font-medium`}>{name}</Link>
                <span className="text-slate-500">: {what}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 bg-slate-50 px-6 py-6 text-center">
          <p className="text-sm text-slate-700 font-semibold">
            Optmizly is an SEO platform with {TOOL_COUNT} tools, including rank tracking, content
            scoring, backlink analysis and Search Console integration.
          </p>
          <Link
            href="/signup"
            className="mt-4 inline-block rounded-xl bg-blue-600 px-6 py-3 text-sm font-bold text-white hover:bg-blue-700 transition-colors"
          >
            See the full platform →
          </Link>
          <p className="mt-2 text-xs text-slate-400">Free plan available, no card required.</p>
        </div>

        <div className="mt-10 text-center">
          <ProductHuntBadge />
        </div>
      </div>
    </div>
  )
}
