// Builds the E-E-A-T checklist article (docs/drafts/eeat-checklist.html) and its download
// (public/downloads/eeat-checklist.pdf) from the one list below, so the two cannot disagree.
//
//   node scripts/build-eeat-checklist.mjs
//
// Edit the checks here, never in the generated files. The article only changes on the site
// when publish-draft.mjs runs; the PDF ships with the next deploy.
import fs from 'node:fs'
import { chromium } from 'playwright'

const UPDATED = '21 December 2026'

const GROUPS = [
  {
    id: 'experience', title: 'Experience checks',
    intro: 'Experience is whether the author has done what the page describes. It shows in details you only get by doing something.',
    checks: [
      ['The author says they have done it', 'I moved our shop from Wix to Shopify in March, and these are the steps I followed.', 'Moving from Wix to Shopify is easy if you follow these steps.'],
      ['There is a result of the author\u2019s own', 'After the change, our checkout page loaded in 1.8 seconds instead of 4.', 'This change will make your pages load faster.'],
      ['There is a photo, screenshot or data the author made', 'A screenshot of the real settings screen, from the author\u2019s own account.', 'A stock photo of someone typing on a laptop.'],
      ['It mentions something that went wrong or surprised them', 'The first import failed because the file used semicolons, so I re-saved it as a standard CSV.', 'Every step works first time, with no problems at all.'],
      ['The process is detailed enough to repeat', 'It names the tools, the settings and the order of the steps.', '\u201cSet it up, then test it.\u201d'],
      ['Where experience disagrees with common advice, it says so', 'Most guides say to post daily. We tested it for a month and saw no difference over three times a week.', 'The same five tips as every other result for the search.'],
    ],
  },
  {
    id: 'expertise', title: 'Expertise checks',
    intro: 'Expertise is whether the author knows the subject. The bar rises with the stakes: tax advice needs more than a recipe.',
    checks: [
      ['The author is named, with relevant background', 'Jane Doe, a chartered accountant who has filed small-business tax returns for 12 years.', 'By Admin.'],
      ['The byline links to an author page', 'The name links to a page with a photo, background and professional profiles.', 'The name is plain text, or there is no name.'],
      ['The advice comes with reasons', 'Book the venue first, because it fixes both your date and your guest limit.', 'A list of instructions with no reasons given.'],
      ['It says when the advice doesn\u2019t apply', 'If you rent, check your lease before drilling into the walls.', 'Advice written as if it applies to every reader.'],
      ['Technical terms are used correctly and explained', 'Jargon is defined the first time it appears.', 'Unexplained acronyms, or a term used in the wrong sense.'],
      ['Advice on health, money, law or safety is written or reviewed by a qualified person', 'Reviewed by Dr Jane Doe, GP, on 3 March 2026. (Mark it N/A if the topic isn\u2019t one of these.)', 'Medication advice with no named author or reviewer.'],
    ],
  },
  {
    id: 'authoritativeness', title: 'Authoritativeness checks',
    intro: 'Authoritativeness is whether others treat you as a go-to source. Most of it lives off the page, but the page can still show it and earn it.',
    checks: [
      ['Claims name a specific source', 'A link to the exact page of the official document.', '\u201cStudies show\u2026\u201d with no link or name.'],
      ['Sources are primary where possible', 'It links to the law, the standard or the original study.', 'It links to another blog\u2019s summary of the study.'],
      ['The page offers something others could cite', 'Original data, a test, a template or a worked example.', 'A rewritten summary of the pages already ranking.'],
      ['Any recognition is named and checkable', 'Quoted in a named newspaper, with a link to the article.', '\u201cAs seen in major publications.\u201d'],
      ['The site covers the topic in depth', 'The page links to related, in-depth pages on the same site.', 'One isolated page on a topic the site doesn\u2019t otherwise cover.'],
    ],
  },
  {
    id: 'trust', title: 'Trust checks',
    intro: 'Google\u2019s rater guidelines call trust the most important part of E-E-A-T. A page that fails these can\u2019t make up for it elsewhere.',
    checks: [
      ['The main claims are accurate and current', 'Every figure was checked against its source on the date the page shows.', 'Last year\u2019s prices, or a tool that no longer exists.'],
      ['The page shows when it was published and updated', 'Published 4 May 2026. Updated 2 December 2026.', 'No date, or a new date on a page whose content hasn\u2019t changed.'],
      ['Facts that will age carry their own date', 'As of December 2026, the plan costs $9 a month.', 'The plan costs $9 a month. (Since when?)'],
      ['Commercial interests are disclosed', 'We earn a commission if you buy through these links. / This is our own product.', 'Affiliate links with no disclosure.'],
      ['It says what it can\u2019t do', 'This won\u2019t fix a manual penalty. For that, see Google\u2019s guidance on manual actions.', 'Guaranteed results, with no limits stated.'],
      ['Reviews and comparisons are fair', 'It names the drawbacks of the product it recommends.', 'Every product reviewed is \u201cthe best\u201d.'],
      ['The headline matches the content', 'A title promising 10 tools lists 10 tools.', 'A title the page never delivers on.'],
    ],
  },
  {
    id: 'site-wide', title: 'Site-wide checks',
    intro: 'These are checked once for the whole site, not per page. Every page inherits them.',
    checks: [
      ['An About page says who runs the site and why', 'Names the people or company, and what qualifies them.', 'A mission statement with no names.'],
      ['Contact details are easy to find', 'An email address or contact form, linked from every page.', 'No way to reach anyone.'],
      ['Privacy policy and terms are linked from every page', 'Both are in the footer.', 'Missing, or hidden on one page nobody can find.'],
      ['The whole site uses HTTPS', 'Every page and every form loads over HTTPS.', 'Browser warnings, or a checkout on HTTP.'],
      ['Every article has a named author', 'All posts carry a byline that links to an author page.', 'Some posts by named people, others by \u201cTeam\u201d.'],
      ['Old pages are reviewed', 'Outdated posts are updated, or merged and redirected.', 'Years-old posts with dead links and retired advice.'],
    ],
  },
]

const total = GROUPS.reduce((n, g) => n + g.checks.length, 0)
if (total !== 30) throw new Error(`expected 30 checks, have ${total}`)

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// ---- article ----
let n = 0
const sections = GROUPS.map(g => {
  const start = n + 1
  const items = g.checks.map(([check, pass, fail]) => {
    n++
    return `  <li><strong>${esc(check)}.</strong><br>Pass: ${esc(pass)}<br>Fail: ${esc(fail)}</li>`
  }).join('\n')
  return `<h2>${g.title}</h2>\n<p>${esc(g.intro)}</p>\n<ol start="${start}">\n${items}\n</ol>`
}).join('\n\n')

const article = `<p>An E-E-A-T checklist turns experience, expertise, authoritativeness and trust into checks you can answer yes or no. Below are 30 of them, each with an example of a pass and a fail, plus a free PDF to print. Run it on any page before you publish or update it.</p>
<p>If you need a refresher on what the letters mean and where they come from, read our <a href="/blog/eeat-guide-for-seo">E-E-A-T</a> guide first.</p>

<h2>How to use this E-E-A-T checklist</h2>
<p>Open the page the way a visitor would, and go through the checks in order. Mark each one as a pass, a fail or not applicable.</p>
<ul>
  <li><strong>A pass needs proof on the page.</strong> If you can't point to the words, the image or the link, it's a fail. What you know about the author doesn't count unless the page shows it.</li>
  <li><strong>Not every check fits every page.</strong> A short definition doesn't need a story of first-hand experience. Mark it N/A and move on.</li>
  <li><strong>Fix the trust checks first.</strong> Google's guidelines put trust at the centre of E-E-A-T, so a failed trust check matters more than a missing photo.</li>
  <li><strong>Run the site-wide checks once.</strong> They cover the whole site, so you only need to repeat them when something changes.</li>
</ul>
<p>The checklist tells you what to fix. If you want a number to track over time, use our <a href="/blog/eeat-score">E-E-A-T score</a> rubric, and for a quick AI estimate, paste the page into the <a href="/tools/eeat">free E-E-A-T checker</a>.</p>

${sections}

<h2>Download the E-E-A-T checklist</h2>
<p><a href="/downloads/eeat-checklist.pdf">Download the checklist as a PDF</a>. It has all 30 checks with a tick box for each, so you can print it and work through a page with a pen. It's free, with no signup.</p>

<h2>How do I run an E-E-A-T audit on a whole site?</h2>
<p>Run the site-wide checks once. Then run the page checks on your most important pages first, such as the ones that bring in the most visitors or sales. Note the checks that fail on many pages, because those usually have one fix, such as adding author pages or a date to your blog template.</p>

<h2>How many checks should a page pass?</h2>
<p>There's no official pass mark. Aim to pass every trust check that applies, and most of the others. A page that fails a trust check, such as hiding an affiliate link, has a problem no number of other passes can make up for.</p>

<h2>What's the fastest way to improve E-E-A-T?</h2>
<p>Start with the fixes that cover many pages at once: named authors with author pages, visible dates, and an honest About page. Then add first-hand detail and sources to your most important pages, one at a time. Don't add experience or credentials you don't have.</p>

<h2>Is this the same as an on-page SEO checklist?</h2>
<p>No. An <a href="/blog/on-page-seo-checklist">on-page SEO checklist</a> covers title tags, headings, URLs and speed. This one covers whether a reader can trust the page. You need both, and they rarely overlap.</p>

<h2>How often should I check E-E-A-T?</h2>
<p>Check a page before you publish it and after any major edit. For older pages, a review once or twice a year catches most stale facts, broken links and outdated advice.</p>
`
fs.writeFileSync('docs/drafts/eeat-checklist.html', article)

// ---- PDF ----
n = 0
const pdfGroups = GROUPS.map(g => `<h2>${g.title.replace(' checks', '')}</h2><ul>${g.checks.map(([check, pass]) => {
  n++
  return `<li><span class="box"></span><span class="num">${n}.</span><span><b>${esc(check)}.</b> <i>Pass:</i> ${esc(pass)}</span></li>`
}).join('')}</ul>`).join('')

const pdfHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 14mm 14mm 16mm }
body { font: 9.6pt/1.35 Arial, Helvetica, sans-serif; color: #111 }
h1 { font-size: 17pt; margin: 0 0 2pt } .sub { color: #555; margin: 0 0 8pt }
.how { border: 1px solid #ccc; border-radius: 4pt; padding: 5pt 7pt; margin-bottom: 6pt }
h2 { font-size: 11.5pt; margin: 9pt 0 3pt; color: #0000cc; break-after: avoid }
ul { list-style: none; padding: 0; margin: 0 }
li { display: flex; gap: 5pt; margin: 0 0 4pt; break-inside: avoid }
.box { flex: none; width: 8pt; height: 8pt; border: 1px solid #333; margin-top: 2pt }
.num { flex: none; width: 14pt; color: #555 } i { color: #555 }
.foot { margin-top: 10pt; color: #555; font-size: 8.5pt }
</style></head><body>
<h1>E-E-A-T Checklist: 30 checks for any page</h1>
<p class="sub">Page: ______________________________________________ &nbsp; Date: ______________</p>
<div class="how">Tick a box only if you can point to the proof on the page. Mark checks that don't fit the page as N/A. Fix failed trust checks first. Run the site-wide checks once for the whole site.</div>
${pdfGroups}
<p class="foot">Pass and fail examples for every check: optmizly.com/blog/eeat-checklist &nbsp;·&nbsp; Updated ${UPDATED}</p>
</body></html>`

fs.mkdirSync('public/downloads', { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
await page.setContent(pdfHtml)
await page.pdf({ path: 'public/downloads/eeat-checklist.pdf', format: 'A4', printBackground: true })
await browser.close()
console.log(`wrote ${total} checks to the article and the PDF`)
