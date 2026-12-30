import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { ProductHuntBadge } from '@/components/product-hunt-badge'
import { buildPageGraph, ORG_ID } from '@/lib/site-schema'
import { FREE_AIV_CHECKS_PER_DAY, FREE_AIV_PROMPTS_PER_CHECK, AIV_TOOL_PUBLISHED as TOOL_PUBLISHED, AIV_TOOL_UPDATED as TOOL_UPDATED } from '@/lib/free-ai-visibility'
import { FreeAiVisibilityChecker } from './client'

const URL = 'https://optmizly.com/tools/ai-visibility-checker'

export const metadata: Metadata = {
  title: 'Free AI Search Visibility Checker Online (No Signup)',
  description:
    'Free online AI visibility checker: see whether Google’s AI Overviews and AI Mode name or cite your brand, and which sites get cited instead. No signup, no card.',
  alternates: { canonical: URL },
  openGraph: {
    title: 'Free AI Search Visibility Checker Online',
    description: 'See whether Google’s AI answers name or cite your brand. Free, online, no signup.',
    url: URL,
    type: 'website',
  },
}

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: 'What does an AI search visibility checker check?',
    a: 'Whether AI-generated answers mention your brand and cite your website for a given question. This one asks Google for the AI Overview and the AI Mode answer to each of your prompts, then reports whether your brand is named, whether your site is among the sources, and which sites are cited instead.',
  },
  {
    q: 'Is this AI search visibility checker free to use online?',
    a: `Yes. It runs in your browser, with no signup, no card and nothing to install. You can run ${FREE_AIV_CHECKS_PER_DAY} checks a day of up to ${FREE_AIV_PROMPTS_PER_CHECK} prompts each. Every prompt buys a live answer from Google, which costs us money, so the daily limit is what lets us keep it free.`,
  },
  {
    q: 'Does it check ChatGPT and Perplexity?',
    a: 'Not yet. It checks Google’s AI Overviews and AI Mode, the AI answers shown inside Google Search. ChatGPT and Perplexity answer differently, so a result here doesn’t tell you how you appear there.',
  },
  {
    q: 'Why does my result change when I check again?',
    a: 'Because the answers do. Google generates AI answers on the fly, and the wording and sources can change from one day to the next for the same question. Treat one check as a snapshot, and run the same prompts again over time to see the pattern.',
  },
  {
    q: 'What should I do if I’m not cited?',
    a: 'Look at the sites cited instead and read the pages they’re cited for. Those show what Google’s AI found useful for that question. Then make sure AI crawlers can reach your pages, and that your page answers the question directly, near the top.',
  },
  {
    q: 'Do you store my brand or prompts?',
    a: 'No. Your brand, website and prompts are sent to Google through our data provider, DataForSEO, to get the answers, and the result goes back to your browser. Nothing is saved. We keep only an IP-based request counter to enforce the daily limit, and it expires within 26 hours.',
  },
]

const SCHEMA_JSON = buildPageGraph({
  path: '/tools/ai-visibility-checker',
  name: 'Free AI Search Visibility Checker',
  datePublished: TOOL_PUBLISHED,
  dateModified: TOOL_UPDATED,
  extra: [
    {
      '@type': 'WebApplication',
      '@id': `${URL}#app`,
      name: 'AI Search Visibility Checker',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any',
      url: URL,
      description:
        'Checks whether Google’s AI Overviews and AI Mode name or cite a brand for the prompts you enter, and lists the sites cited instead.',
      isAccessibleForFree: true,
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

const fmt = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export default function AiVisibilityCheckerPage() {
  return (
    <div className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SCHEMA_JSON }} />
      <PageHeader />

      <div className="mx-auto max-w-3xl px-6 py-14">
        <div className="mb-10 text-center">
          <h1 className="text-4xl font-black tracking-tight text-slate-900 md:text-5xl">
            Free AI Search Visibility Checker
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-slate-600">
            Check online whether Google&rsquo;s AI answers name your brand and cite your site for
            the questions your customers ask, and who gets cited instead. Free, no signup, nothing
            to install.
          </p>
        </div>

        <FreeAiVisibilityChecker />

        <div className="mt-16 grid gap-5 sm:grid-cols-3">
          {[
            ['Real answers, not estimates', 'Each prompt is sent to Google live, and we read the AI Overview and the AI Mode answer it returns.'],
            ['Named versus cited', 'Being named in the text and being linked as a source are reported separately. A citation is the stronger of the two.'],
            ['Nothing is stored', 'The result goes back to your browser and nowhere else. Run the same prompts again any day.'],
          ].map(([h, p]) => (
            <div key={h} className="rounded-2xl border border-slate-200 p-5">
              <h2 className="m-0 text-sm font-bold text-slate-800">{h}</h2>
              <p className="m-0 mt-2 text-xs leading-relaxed text-slate-600">{p}</p>
            </div>
          ))}
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 p-6">
          <h2 className="m-0 text-lg font-bold text-slate-900">How to read your results</h2>
          <p className="mt-2 text-sm text-slate-600">Each prompt gets one of four results for each of Google&rsquo;s two AI surfaces:</p>
          <dl className="mt-4 space-y-3 text-sm">
            {[
              ['Cites your site', 'Your website is one of the answer’s sources. This is the result to aim for, because it can send visitors to you.'],
              ['Names you, but doesn’t cite you', 'Google knows your brand, but uses other sites as sources. Look at which ones, and what their pages offer that yours doesn’t.'],
              ['Answers without you', 'There’s an AI answer, and you’re not in it. The sites cited instead are your real competitors for this question.'],
              ['No AI answer', 'Google didn’t show an AI answer for this prompt at all. That’s not a finding about your site. Try a question that’s phrased the way people actually ask it.'],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="font-semibold text-slate-800">{t}</dt>
                <dd className="ml-0 leading-relaxed text-slate-600">{d}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 p-6">
          <h2 className="m-0 text-lg font-bold text-slate-900">Choosing good prompts</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            The example prompts test whether Google&rsquo;s AI knows your brand at all. The more
            useful test is the questions your customers ask before they&rsquo;ve heard of you,
            such as &ldquo;best accounting software for freelancers&rdquo; rather than your
            company&rsquo;s name. Use the searches your site already appears for in Search
            Console, the questions customers ask your sales team, and the comparisons people
            make in your market.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Results are for the United States, in English. Answers can differ by location, so
            what you see in your own browser may not match exactly.
          </p>
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 p-6">
          <h2 className="m-0 text-lg font-bold text-slate-900">If you&rsquo;re not visible</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            First check that AI engines can reach and read your pages. Our free{' '}
            <Link href="/tools/ai-search-readiness" className="font-semibold text-blue-600 hover:underline">AI Search Readiness Audit</Link>{' '}
            shows whether your robots.txt blocks AI crawlers and whether your content survives
            without JavaScript. Then read our guides on{' '}
            <Link href="/blog/ai-search-readiness-audit" className="font-semibold text-blue-600 hover:underline">the 12 checks before you optimise for AI answers</Link>{' '}
            and{' '}
            <Link href="/blog/how-to-get-cited-by-chatgpt-and-perplexity" className="font-semibold text-blue-600 hover:underline">how to get cited by AI search</Link>.
          </p>
        </div>

        <div className="mt-12">
          <h2 className="mb-4 text-lg font-bold text-slate-900">Questions</h2>
          <div className="space-y-5">
            {FAQ.map(({ q, a }) => (
              <div key={q} className="rounded-2xl border border-slate-200 p-6">
                <h3 className="m-0 mb-2 text-base font-bold text-slate-900">{q}</h3>
                <p className="m-0 text-sm leading-relaxed text-slate-600">{a}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-xs text-slate-500">
            Built by Aravindraj, who runs Optmizly (<Link href="/about" className="text-blue-600 hover:underline">about</Link>).
            Published <time dateTime={TOOL_PUBLISHED}>{fmt(TOOL_PUBLISHED)}</time>. Last updated{' '}
            <time dateTime={TOOL_UPDATED}>{fmt(TOOL_UPDATED)}</time>.
          </p>
        </div>

        <p className="mt-12 text-center text-sm text-slate-500">
          Also free, no signup:{' '}
          <Link href="/tools/ai-search-readiness" className="font-semibold text-blue-600">AI Search Readiness</Link>
          {' · '}
          <Link href="/tools/eeat" className="font-semibold text-blue-600">E-E-A-T Checker</Link>
          {' · '}
          <Link href="/tools/ai-regex" className="font-semibold text-blue-600">AI Regex</Link>
          {' · '}
          <Link href="/tools/find-clients" className="font-semibold text-blue-600">Find SEO Clients</Link>
        </p>

        <div className="mt-10 text-center">
          <ProductHuntBadge />
        </div>
      </div>
    </div>
  )
}
