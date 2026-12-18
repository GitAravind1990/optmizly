# optmizly.com blog content plan: brief for Claude Code

## How to use this file

This file lives at `docs/content-plan.md`. Point Claude Code at it.

### Instructions for Claude Code

You are implementing an SEO content plan for optmizly.com, a SaaS that offers SEO tools (content scoring, an E-E-A-T checker, AI search readiness, AI regex, find-clients).

1. **Explore the repo first.** Find out how blog posts are stored (MDX/Markdown files, CMS, database), how frontmatter or metadata works (title, meta description, slug, author, dates), how tool pages are built, and where schema (JSON-LD) is added. Follow the existing conventions; don't add a new system.
2. **Work one item at a time, in the order under "Publishing order".** Finish each item and stop to show a summary before starting the next, unless told to continue.
3. **Refreshes (R1–R5): never change the existing URL or slug.** Rewrite the content and metadata in place. Keep any existing internal links that still make sense.
4. **New articles (A1–D3): use the slug given.** Write 1,500–2,500 words that cover every H2/H3 in the outline. Use the focus keyword in the title, H1, first 100 words, slug, meta description and at least one H2. Use secondary keywords naturally; never stuff them.
5. **Don't invent first-hand evidence.** Each item lists E-E-A-T evidence (screenshots, test results, real numbers, case studies, author bios). Never make these up. Insert a clearly marked placeholder instead, such as `<!-- TODO(EEAT): screenshot of content score before/after for a real post -->`, and list every placeholder in your summary. The same applies to competitor prices and features in A4: mark them `TODO(verify)` with the date to check.
6. **Don't invent statistics, studies or quotes.** Link only to sources you can name with confidence: Google Search Central documentation and the Search Quality Rater Guidelines are fine. Otherwise leave a `TODO(source)`.
7. **Internal links:** follow the rules under "Topic clusters". Link only to pages that exist in the repo. If a target doesn't exist yet, leave a `TODO(link: A2)` marker and link it once that page is built.
8. **Schema:** add Article and Person JSON-LD on posts, FAQPage where a post has an FAQ section, and WebApplication on tool pages, using whatever schema system the repo already has.
9. **Site-wide fixes:** do the technical items (author pages, bylines and dates, schema, noindex and redirects) when you reach them in the order. Ask before changing hosting, DNS or auth configuration (for example for `clerk.optmizly.com`).
10. **Writing style:** plain, direct, second person, short paragraphs, no filler intros. Open each article with an answer-first paragraph of 40–60 words, so it can be quoted in featured snippets and AI answers.

**Notes on this repo (checked 2026-12-18):**

- Blog posts are rows in the `BlogPost` table (Prisma, Supabase), not files. Existing posts are seeded by `scripts/seed-blog.ts`, and the page is `src/app/blog/[slug]`. Read both before writing anything, and reuse the existing route and fields: `title`, `description`, `content`, `contentType`, `category`, `tags`, `readingTime`, `author`, `authorTitle`, `publishedAt`. Note that `updatedAt` is set automatically by Prisma.
- The database is production. Draft new posts with `published: false`, and ask before any write that changes a live post.
- Pushing to `main` deploys to production within seconds (see CLAUDE.md). Work on a branch and open a pull request. Don't push to `main` unless told to.
- Some existing posts overlap with this plan: `what-is-eeat-and-how-to-improve-your-score` overlaps with R3 and B1, `how-to-refresh-old-content` with A3, and `on-page-seo-checklist` with B2. Before writing a planned post, check for an existing one on the same topic. If one exists, propose merging into it or giving the planned post a distinct angle, and suggest a 301 redirect for anything retired, so two pages don't compete for the same keyword.
- Tool pages live in `src/app/tools/` (`eeat`, `ai-regex`, `ai-search-readiness`, `find-clients`). There is no content-score tool page there.

**Open question to resolve before you start:** Search Console shows no content-score tool page. Check the repo for one. If there isn't one, link the "content score tool" calls to action to the closest product page and flag it.

---

## What the Search Console data says

Google already links optmizly.com to two topics: content scoring and E-E-A-T. Over the last three months (17 Sep – 16 Dec 2026) the site had 575 impressions but only 1 click. So the job now is to rank higher for those topics, not to spread out into new ones.

| Topic | Impressions (3 mo) | Avg position | What it means |
| --- | --- | --- | --- |
| Content score | 280 | 36.8 | The biggest demand; one post gets almost all of it |
| E-E-A-T checker | 82 | 74.7 | Demand is there, but the tool page is too thin to rank |
| Keyword research | 30 | 35.1 | Beginner intent; has potential to grow |
| AI visibility / AI search | 19 | 66.5 | An early, growing topic that fits the AI readiness tool |
| Find clients / prospecting | 8 | 45.5 | Small, but fits the find-clients tool |
| AI regex | 4 | 12.7 | Already near page 1; a small, easy win |

This plan covers 5 refreshes of existing pages and 12 new articles, grouped into 4 clusters. Optimizely pricing searches (16 impressions) are left out on purpose: they come from people looking for a different company.

## Topic clusters

| Cluster | Pillar page (main keyword) | Supporting articles | Tool it leads to |
| --- | --- | --- | --- |
| A. Content scoring | /blog/what-is-a-content-score (content score) | A1 Content quality score · A2 How to check your content score · A3 Content performance score · A4 Content scoring tools compared | Content score tool |
| B. E-E-A-T | /blog/eeat-guide-for-seo (E-E-A-T) | B1 E-E-A-T score · B2 E-E-A-T checklist · B3 Showing first-hand experience | /tools/eeat |
| C. Keyword research | /blog/keyword-research-for-beginners (keyword research for beginners) | C1 How to find your first keyword · C2 Search intent | Content score tool, SERP analysis post |
| D. AI search and SEO workflow | /blog/how-to-optimise-content-for-ai-search (optimise content for AI search) | D1 AI search readiness audit · D2 Regex for Google Search Console · D3 How to find SEO clients | /tools/ai-search-readiness, /tools/ai-regex, /tools/find-clients |

Internal linking rules:

- Every supporting article links to its pillar in the first 150 words, using the pillar's keyword as anchor text.
- The pillar links down to every supporting article from the section that covers that subtopic.
- Every article has one call to action, placed in context, that leads to its cluster's tool.
- Clusters A and B link to each other: content scores and E-E-A-T are the two ways the site judges quality.

## Refreshes (keep URLs unchanged)

### R1. What Is a Content Score? How Content Scoring Works in SEO (2027 Guide)

- **URL:** /blog/what-is-a-content-score (now 329 impressions, position 34.8)
- **Focus keyword:** content score
- **Secondary keywords:** content scoring, SEO content score, content quality score, content index, how do I check my content score
- **Intent:** informational, from people deciding whether to use a scoring tool
- **Meta description:** What a content score measures, how tools calculate it, what a good score is, and how to raise yours without writing for a robot.
- **Outline:**
  - H2 What is a content score?: a 40–50 word definition written to be quoted in AI answers and featured snippets
  - H2 How content scoring works
    - H3 Topic and entity coverage
    - H3 Search intent match
    - H3 Structure and readability
    - H3 E-E-A-T signals (link to cluster B)
  - H2 What is a good content score?: score ranges in a table, and why 100 isn't the goal
  - H2 SEO content score vs content quality score (link to A1)
  - H2 How to check your content score (link to A2 and the tool)
  - H2 How to improve a low content score: a 7-step list
  - H2 Does Google use content scores?: be honest that no Google score exists; tools only approximate ranking signals
  - H2 FAQ: 4–5 questions taken from the query list
- **E-E-A-T:** scored before-and-after screenshots of a real post; a named author with an SEO bio; a "how we score" methodology box; a reviewed-on date.

### R2. Free E-E-A-T Checker: Score Your Page's Experience, Expertise, Authority and Trust

- **URL:** /tools/eeat (now 122 impressions, position 57.7, 1 click)
- **Focus keyword:** E-E-A-T checker
- **Secondary keywords:** EEAT score checker, E-E-A-T score, best EEAT checker, Google EEAT checker, EEAT SEO checker
- **Intent:** transactional: people want to use a tool now
- **Outline:** keep the tool above the fold, then add 600–900 words below it:
  - H2 What this E-E-A-T checker looks at: the signals checked for each letter
  - H2 How to read your results
  - H2 Example report: a real page's score, explained
  - H2 How to fix a low score (link to B2 and the guide)
  - H2 Limitations: what no tool can judge, such as offline reputation
  - H2 FAQ, with FAQPage schema
- **E-E-A-T:** state who built the tool and why; show the scoring rules plainly; add WebApplication schema.

### R3. E-E-A-T in SEO: The Complete Guide (Experience, Expertise, Authority, Trust)

- **URL:** /blog/eeat-guide-for-seo
- **Focus keyword:** E-E-A-T
- **Secondary keywords:** EEAT, E.E.A.T, Google E-E-A-T, E-E-A-T meaning
- **Outline:** H2 What E-E-A-T means · H2 Each letter explained (an H3 for each of the four) · H2 Why trust matters most · H2 YMYL topics · H2 Is E-E-A-T a ranking factor? · H2 How to improve it (link to B2 and B3) · H2 Check your page (tool call to action) · H2 FAQ
- **E-E-A-T:** quote and link Google's Search Quality Rater Guidelines and Search Central documentation directly, rather than another blog's summary of them.

### R4. Keyword Research for Beginners: A Step-by-Step Guide (Free Tools Included)

- **URL:** /blog/keyword-research-for-beginners (now 36 impressions, position 29.7)
- **Focus keyword:** keyword research for beginners
- **Secondary keywords:** keyword research 101, keyword research for dummies, how to do initial keyword research
- **Outline:** H2 What keyword research is · H2 Key terms (volume, difficulty, intent) · H2 A 6-step process (an H3 per step) · H2 Free keyword research tools · H2 Choosing your first keyword (link to C1) · H2 Common beginner mistakes · H2 FAQ
- **E-E-A-T:** walk through one real keyword from seed to final pick, with screenshots of each step.

### R5. How to Check Your AI Visibility in ChatGPT, Perplexity and Google AI Overviews

- **URL:** /blog/ai-visibility-checker (now position 63.1)
- **Focus keyword:** how to check AI visibility
- **Secondary keywords:** AI visibility checker, am I visible in ChatGPT, how to get cited in ChatGPT and Perplexity
- **Outline:** H2 What AI visibility means · H2 Manual checks: a prompt list to test · H2 Tools that track AI visibility · H2 What to do if you're not cited (link to /blog/how-to-get-cited-by-chatgpt-and-perplexity) · H2 FAQ
- **E-E-A-T:** show results from one real test run, with prompts, dates and the answers you got.

## New articles

### A1. Content Quality Score: 9 Signals That Separate Good Content From Filler

- **Focus keyword:** content quality score (30 impressions, position 37)
- **Secondary keywords:** content quality, article score, blog score, content criteria
- **Slug:** /blog/content-quality-score
- **Outline:**
  - H2 What a content quality score measures
  - H2 The 9 signals: an H3 for each (intent match, depth, originality, accuracy, freshness, structure, readability, author credibility, engagement)
  - H2 Content quality score vs SEO content score (link to R1)
  - H2 How to audit quality across a whole blog
  - H2 FAQ
- **E-E-A-T:** score 3 real articles side by side and explain each score.

### A2. How to Check Your Content Score: A Step-by-Step Walkthrough

- **Focus keyword:** how to check content score
- **Secondary keywords:** content score checker, check SEO content score, score content
- **Slug:** /blog/how-to-check-content-score
- **Outline:** H2 Before you start: pick the right keyword · H2 Step 1–5, an H3 for each, with screenshots · H2 Reading the results · H2 What to fix first · H2 Manual check without a tool · H2 FAQ
- **E-E-A-T:** record a real scoring session and embed the video or a GIF.

### A3. Content Performance Score: How to Tell if a Blog Post Is Actually Working

- **Focus keyword:** content performance score (7 impressions, position 56)
- **Secondary keywords:** content performance metrics, measure content performance
- **Slug:** /blog/content-performance-score
- **Outline:** H2 Quality score vs performance score · H2 Metrics that matter (impressions, CTR, position, conversions) · H2 Building a simple performance score in Google Sheets · H2 When to refresh, merge or delete a post · H2 FAQ
- **E-E-A-T:** use optmizly.com's own Search Console numbers as the worked example. Readers trust real, modest numbers.

### A4. Content Scoring Tools Compared: Clearscope vs Surfer vs MarketMuse vs Optmizly

- **Focus keyword:** content scoring tools
- **Secondary keywords:** best content scoring tool, Surfer alternative, content optimization tools
- **Slug:** /blog/content-scoring-tools
- **Outline:** H2 How we tested · H2 Comparison table · H2 One H2 per tool (score method, price, pros, cons, best for) · H2 Which tool should you pick? · H2 FAQ
- **E-E-A-T:** score the same article in every tool and publish the screenshots. Disclose that optmizly is your product, and list where competitors win. Check each competitor's price on the publish date.

### B1. E-E-A-T Score: What It Is and How to Measure It (Google Doesn't Give One)

- **Focus keyword:** E-E-A-T score (EEAT score and e-e-a-t score together: about 30 impressions)
- **Secondary keywords:** content EAT score, EEAT score checker, measure E-E-A-T
- **Slug:** /blog/eeat-score
- **Outline:** H2 Is there an official E-E-A-T score? · H2 How tools estimate one · H2 A scoring rubric (table: signal, weight, how to check) · H2 Scoring a page step by step · H2 Check yours (tool call to action) · H2 FAQ
- **E-E-A-T:** publish the full rubric so readers can score a page by hand.

### B2. E-E-A-T Checklist: 30 Checks to Run on Any Page

- **Focus keyword:** E-E-A-T checklist
- **Secondary keywords:** EEAT audit, how to improve E-E-A-T
- **Slug:** /blog/eeat-checklist
- **Outline:** H2 How to use this checklist · H2 Experience checks · H2 Expertise checks · H2 Authoritativeness checks · H2 Trust checks · H2 Site-wide checks · H2 Downloadable checklist
- **E-E-A-T:** offer the checklist as a download, which can double as a lead magnet. Give an example of a pass and a fail for each check.

### B3. How to Show First-Hand Experience in Your Content (With Examples)

- **Focus keyword:** experience in E-E-A-T
- **Secondary keywords:** first-hand experience content, show experience SEO
- **Slug:** /blog/first-hand-experience-eeat
- **Outline:** H2 Why Google added the extra E · H2 10 ways to show experience (an H3 each: original photos, data, test results, case studies and so on) · H2 Before-and-after rewrites · H2 FAQ
- **E-E-A-T:** the article should practise what it preaches, using your own screenshots and tests throughout.

### C1. How to Find Your First Keyword: A Beginner's Walkthrough

- **Focus keyword:** how to find your first keyword (from the queries "my first keyword" and "keyword first")
- **Secondary keywords:** first keyword to target, easy keywords for new sites, low competition keywords
- **Slug:** /blog/find-your-first-keyword
- **Outline:** H2 Why your first keyword matters for a new site · H2 What makes a keyword winnable · H2 The 5-step process (an H3 each) · H2 Worked example from start to finish · H2 After you rank: next keywords · H2 FAQ
- **E-E-A-T:** show how optmizly.com picked its own first keyword, and the result.

### C2. Search Intent: How to Match Your Content to What Searchers Want

- **Focus keyword:** search intent
- **Secondary keywords:** types of search intent, keyword intent, match search intent
- **Slug:** /blog/search-intent
- **Outline:** H2 What search intent is · H2 The 4 types (an H3 each, with real query examples) · H2 How to read intent from the results page (link to /blog/serp-analysis-why-you-are-not-ranking) · H2 Fixing a page with mismatched intent · H2 FAQ
- **E-E-A-T:** include a real case where changing the format, not the words, moved a page's ranking.

### D1. AI Search Readiness Audit: 12 Checks Before You Optimise for AI Answers

- **Focus keyword:** AI search readiness (also "AI readiness audit tool")
- **Secondary keywords:** AI SEO audit, optimise for AI Overviews, LLM visibility
- **Slug:** /blog/ai-search-readiness-audit
- **Outline:** H2 What AI search readiness means · H2 Technical checks (crawler access, robots.txt, llms.txt, rendering) · H2 Content checks (answer-first sections, entities, citations) · H2 Authority checks (mentions, reviews) · H2 Run the audit automatically (link to /tools/ai-search-readiness) · H2 FAQ
- **E-E-A-T:** run the audit on 3 well-known sites and publish what you found. Date the article, because AI search changes fast.

### D2. Regex for Google Search Console: 15 Copy-and-Paste Filters

- **Focus keyword:** regex for Google Search Console
- **Secondary keywords:** AI regex generator, GSC regex filter, regex for SEO
- **Slug:** /blog/regex-for-google-search-console
- **Outline:** H2 Where regex works in Search Console · H2 15 filters (an H3 each: question queries, branded queries, long-tail queries and so on) · H2 Writing your own with the AI regex tool · H2 Common errors · H2 FAQ
- **E-E-A-T:** test every pattern in a real Search Console property and show a screenshot of each. Search Console uses RE2 syntax, so check each pattern against RE2.

### D3. How to Find SEO Clients: 8 Prospecting Methods That Work in 2027

- **Focus keyword:** how to find SEO clients ("where to find SEO clients" at position 73)
- **Secondary keywords:** SEO client prospecting, SEO prospect list, get SEO clients
- **Slug:** /blog/how-to-find-seo-clients
- **Outline:** H2 Pick a niche first · H2 8 methods (an H3 each) · H2 Outreach templates · H2 Qualifying a prospect · H2 Automate it (link to /tools/find-clients) · H2 FAQ
- **E-E-A-T:** share real reply rates from your own or a customer's outreach, with permission.

## Site-wide E-E-A-T fixes

- [ ] Author pages: one per writer, with a photo, real name, SEO experience, LinkedIn link and Person schema. Link to them from every byline.
- [ ] Bylines and dates: show the author, "published" and "last updated" dates on every post, plus a "reviewed by" line on the pillar pages.
- [ ] About page: name the founders, explain why optmizly exists, and give a company address and registration details.
- [ ] Methodology page: explain how the content score and E-E-A-T checker calculate results, and link to it from both tools and from R1, R2 and B1.
- [ ] Original data: publish one small study each quarter (for example, the content scores of the top 10 results for 100 keywords).
- [ ] Trust pages: keep Contact, Privacy and Refund linked in the footer.
- [ ] Brand clarity: say "optmizly (not Optimizely)" once on the About page and in Organization schema.
- [ ] Index hygiene: noindex clerk.optmizly.com and 301 redirect http:// to https:// (ask before changing hosting or auth config).
- [ ] Schema: Article and Person on posts, FAQPage where a post has an FAQ, WebApplication on tool pages, and Organization on the homepage.

## Publishing order

1. R1 content score pillar, R2 E-E-A-T checker page, plus the author pages and methodology page
2. A1 content quality score, B1 E-E-A-T score
3. R3 E-E-A-T guide, A2 how to check your content score
4. B2 E-E-A-T checklist, R4 keyword research pillar
5. A4 content scoring tools compared, C1 first keyword
6. R5 AI visibility, D1 AI search readiness audit
7. B3 first-hand experience, A3 content performance score
8. C2 search intent, D2 regex for Search Console, D3 finding SEO clients

## Done criteria for each item

- Every H2/H3 in the outline is covered.
- Focus keyword placement is done: title, H1, slug, meta description, first 100 words, one H2.
- Internal links follow the cluster rules, and none point to pages that don't exist.
- Schema is added and valid.
- Every `TODO(EEAT)`, `TODO(source)`, `TODO(verify)` and `TODO(link)` placeholder is listed in the summary.
- The site builds and lint passes.
