import Link from 'next/link'
import type { Metadata } from 'next'
import { PRIVACY_UPDATED, legalDate } from '@/lib/legal'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = { title: 'Privacy Policy – Optmizly' }

const sections = [
  {
    title: '1. Who We Are',
    body: `Optmizly ("we", "us", "our") operates the Optmizly platform at Optmizly.com. We are the data controller for personal data collected through the Service. For privacy enquiries, contact us at privacy@Optmizly.com.`,
  },
  {
    title: '2. Information We Collect',
    body: `Account data: When you register, we collect your name and email address via Clerk (our authentication provider). Payment data: When you subscribe to a paid plan, your payment information is processed by DoDo Payments. We never see or store your card details. Usage data: We record the number of analyses you run each month to enforce plan limits. Analysis data: Content, URLs and domains you submit are sent to our AI provider and to the SEO data providers listed in section 5 to generate results. AI processing is currently performed by Groq; we may use Anthropic instead, and section 5 names both. Results, along with a snippet of the submitted content and any URL analysed, are stored against your account so you can revisit them in your analysis history, and are deleted when you delete the analysis or your account. Connected-service data: If you connect Google Search Console, we retrieve and store search performance data for your properties – see section 6. Technical data: We may collect standard server logs including IP addresses and browser user-agent strings for security and diagnostics.

Prospect data (SEO Client Finder): This tool is for finding businesses to approach, so the data it stores is about those businesses rather than about you. When you search an industry and location, we send those terms to the Google Places API and receive a list of matching businesses. For each result with a website we request its homepage once and check it for technical SEO issues. We store, against your account, the business name, address, phone number and website returned by Google, the issues found, and any contact details the business publishes on that homepage - typically an email address, a telephone number and links to social profiles. These are read from the page as a visitor would find them. We do not buy contact data, do not use an enrichment provider, do not guess addresses from name patterns, and do not attempt to identify individuals; where a site offers both a general mailbox such as info@ and a named one, the general mailbox is shown first. If you contact a business you find here, you are the sender and are responsible for complying with the marketing and electronic-communications rules that apply to you. Searches are kept so you can revisit them - see section 8 - and are deleted when you delete the search or your account.

Free tools used without an account: Some tools can be used without registering, and how much of what you submit reaches our AI provider depends on the tool. The AI Regex Generator sends only a sample as context for writing the pattern – up to 15 lines, each truncated to 120 characters – and matches the rest on our own servers, so it is not sent anywhere. The E-E-A-T Checker sends the first 3,000 characters of the content you paste, because assessing that content is the analysis itself. The AI Search Readiness Audit sends nothing to any third party at all: when you give it a web address, our own servers request that page once, along with the site's robots.txt and llms.txt files if they exist, and all of the checks run on our servers with no AI provider and no data provider involved. Nothing you submit through these tools is stored: there is no account to store it against, no record is written to our database, and it is not used to train any model. To cap abuse and cost we keep a request counter keyed to your IP address in our rate-limiting store, hosted by Upstash. It is not linked to any account and is not used for any other purpose. For most of these tools the counter expires within 26 hours; the free prospect search has a monthly allowance, so its counter expires within 32 days.`,
  },
  {
    title: '3. How We Use Your Information',
    body: `We use your data to: (a) provide and maintain the Service; (b) enforce monthly usage limits; (c) send transactional emails (account confirmation, subscription receipts, password resets); (d) detect fraud and abuse; (e) comply with legal obligations. If you accept cookies, we also measure which of our own ads led to a free check, a new account or a paid plan, using Google Ads and Meta (Facebook and Instagram) (see sections 5 and 9). If you accept cookies, Google and Meta may add your browser to a list of Optmizly visitors, so we can show you our ads later. We never use the content, URLs or keywords you analyse for this. We do not sell or rent your personal data.`,
  },
  {
    title: '4. Legal Basis for Processing (GDPR)',
    body: `If you are located in the European Economic Area (EEA) or UK, we process your personal data under the following legal bases: Contract performance – processing necessary to provide the Service you have subscribed to. Legitimate interests – security monitoring, fraud prevention, and product improvement, where these do not override your rights. Legal obligation – where we are required to retain or disclose data by law. Consent – where we ask for your explicit consent (e.g. optional marketing emails).`,
  },
  {
    title: '5. Third-Party Services',
    body: `We share data with the following sub-processors to operate the Service: Clerk (authentication and user management), Supabase/PostgreSQL (database), DoDo Payments (payment processing), Groq (AI analysis – our current AI provider; content you submit is processed under Groq's API terms), Anthropic (alternative AI provider, used when configured, under Anthropic's API terms), Resend (transactional email), Upstash (Redis-hosted rate limiting — receives your IP address as part of a request counter, described in section 8), Vercel (hosting, edge functions, and cookieless page-view and page-speed measurement), PostHog (product analytics and error monitoring), Microsoft Clarity (session analytics – records how you interact with our pages, including clicks, scrolling and pointer movement, and replays them so we can see where the product is confusing; it runs only if you accept cookies, and never on visitors who decline), Google Ads (ad measurement and showing our ads to past visitors – if you accept cookies, tells Google that a click on one of our ads led to a free check, a new account or a paid plan, and that plan's price; Google receives an ad click identifier, the page address, your IP address and browser details, but not your name, email or anything you analyse; its code is delivered by Google Tag Manager), Meta Platforms (Facebook and Instagram ad measurement and showing our ads to past visitors – if you accept cookies, your browser and our server tell Meta about a visit, a free check, a new account or a paid plan, and that plan's price; Meta receives browser and ad click identifiers, the page address, your IP address and browser details, but not your name, email or anything you analyse), Affonso (affiliate programme tracking – if you arrive through an affiliate's link, receives the affiliate's code, the page you came from, campaign and ad click tags in the link, your IP address and browser details, and a random visitor ID; if you then buy a plan, its referral ID is attached to your payment at DoDo Payments, which shares that payment with Affonso so the affiliate can be paid), DataForSEO (keyword, ranking, backlink and domain metrics, and Google's AI Overview and AI Mode answers – we send the keywords, domains and URLs you analyse, and the brand names, websites and prompts entered in our free AI visibility checker, including by visitors who are not signed in), and Google (Search Console, PageSpeed Insights and Maps/Places APIs, used to retrieve performance and location data for the sites you analyse or connect). Each service operates under its own privacy policy and data processing agreements. Please review Groq's privacy policy at groq.com and Anthropic's at anthropic.com.`,
  },
  {
    title: '6. Google User Data (Search Console Integration)',
    body: `Optmizly offers an optional integration with Google Search Console. It is never enabled by default – it applies only if you explicitly connect your Google account from Settings → Integrations.

What we access: we request the read-only scope https://www.googleapis.com/auth/webmasters.readonly. This grants us permission to read, and never to modify, your Search Console data. We retrieve (a) the list of Search Console properties your Google account can access, and (b) search performance rows for the properties you sync, consisting of the search query, date, country, device, impressions, clicks, click-through rate and average position.

How we use it: this data is used solely to show you your own search performance inside Optmizly, and to improve the accuracy of the keyword, difficulty and ranking estimates the Service presents to you. It is Google's own measurement of how your site performs, and we use it to check and calibrate estimates that would otherwise come from third-party vendors.

How we store it: OAuth access and refresh tokens are encrypted at rest using AES-256-GCM and are used only to call the Google Search Console API on your behalf. Retrieved search performance rows are stored in our database against your account.

What we do not do: we do not sell this data, share it with third parties, use it for advertising, use it to train artificial intelligence or machine learning models, or make it available to other Optmizly users. Optmizly's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.

Revoking access: you can disconnect at any time from Settings → Integrations, which revokes our token with Google and deletes it from our systems, or from your Google Account permissions page at myaccount.google.com/permissions. Disconnecting stops all further collection. Search performance data already retrieved remains stored against your account until you delete your account or ask us to remove it at privacy@Optmizly.com, at which point it is deleted.`,
  },
  {
    title: '7. International Data Transfers',
    body: `Our infrastructure is primarily hosted in the United States. If you are based in the EEA or UK, your data may be transferred to and processed in the US. Where required, such transfers are governed by Standard Contractual Clauses (SCCs) or other approved safeguards under GDPR Chapter V.`,
  },
  {
    title: '8. Data Retention',
    body: `We retain your account data (email, plan, usage counts) for as long as your account is active. Saved analyses, projects and any search performance data retrieved from a connected Google Search Console account are retained while your account is active, so that historical comparisons remain available to you. If you delete your account, all of this personal data is removed from our systems within 30 days, except where retention is required by law. SEO Client Finder searches, including the prospect and contact details described in section 2, are kept for your last 50 searches; older ones are deleted automatically as new searches are run, and all of them are removed if you delete your account. Monthly usage counts are reset each calendar month. Server logs are retained for up to 90 days. Rate-limiting counters contain an IP address and are held by Upstash: the general per-request limit that applies to all traffic expires within minutes, the daily allowances on tools usable without an account expire within 26 hours, and the free prospect search's monthly allowance expires within 32 days. Data submitted to those tools is never stored.`,
  },
  {
    title: '9. Cookies',
    body: `We use session cookies for authentication, managed by Clerk. These are strictly necessary for the Service to function and are set whether or not you accept optional cookies. We sell no data. If you accept cookies on the banner, we also set analytics cookies for PostHog and Microsoft Clarity, which measure how the product is used and record page interactions so we can find what is confusing, and Google Ads and Meta cookies, which measure whether our own ads work and let us show Optmizly ads on other sites to people who have visited ours. You can turn off personalised Google ads at any time at myadcenter.google.com, and personalised Facebook and Instagram ads in the ad preferences of your Meta account. If you choose Decline, or don't answer, none of these is loaded. Affiliate links are separate and do not depend on that choice: if you arrive through one, Affonso sets cookies for 30 days, and keeps a random visitor ID in your browser's storage, so the affiliate can be credited if you subscribe. Its script loads on every page, but records nothing unless you came through such a link. Two more things do not depend on that choice, because neither uses cookies. Vercel Web Analytics and Speed Insights count page views and measure page speed. Our servers also send PostHog error reports, and basic events from signed-in accounts (for example, that a tool was run or a checkout started), linked to your account ID and plan. You can change your mind by clearing this site's data in your browser, which removes the stored choice and shows the banner again. You can control cookies through your browser settings, but disabling session cookies will prevent you from logging in.`,
  },
  {
    title: '10. Your Rights',
    body: `Depending on your location, you may have the following rights regarding your personal data: Access – request a copy of the data we hold about you. Rectification – request correction of inaccurate data. Erasure ("right to be forgotten") – request deletion of your data. Restriction – request that we limit how we process your data. Portability – receive your data in a structured, machine-readable format. Objection – object to processing based on legitimate interests. Withdrawal of consent – where processing is based on consent, withdraw it at any time. To exercise any of these rights, contact us at privacy@Optmizly.com. We will respond within 30 days. EEA/UK users also have the right to lodge a complaint with their local supervisory authority.`,
  },
  {
    title: '11. Children\'s Privacy',
    body: `The Service is not directed at children under the age of 16. We do not knowingly collect personal data from children. If you believe we have inadvertently collected data from a child, contact us at privacy@Optmizly.com and we will delete it promptly.`,
  },
  {
    title: '12. Security',
    body: `We implement industry-standard technical and organisational measures to protect your data. Passwords are managed by Clerk and are never stored by Optmizly directly. All data is transmitted over HTTPS/TLS. Payment information is handled entirely by DoDo Payments and is never stored on our servers. Credentials for connected third-party accounts, such as Google Search Console OAuth tokens, are encrypted at rest using AES-256-GCM. Despite these measures, no internet transmission is 100% secure and we cannot guarantee absolute security.`,
  },
  {
    title: '13. Changes to This Policy',
    body: `We may update this Privacy Policy from time to time. We will notify you by email for material changes and update the "Last updated" date above. Continued use of the Service after changes constitutes acceptance of the revised Policy.`,
  },
  {
    title: '14. Contact',
    body: `For privacy-related questions or to exercise your rights, contact us at privacy@Optmizly.com. We aim to respond to all requests within 30 days.`,
  },
]

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white">
      <PageHeader />

      <div className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-4xl font-black mb-2">Privacy Policy</h1>
        <p className="text-slate-400 text-sm mb-12">Last updated: <time dateTime={PRIVACY_UPDATED}>{legalDate(PRIVACY_UPDATED)}</time></p>

        {sections.map(s => (
          <section key={s.title} className="mb-10">
            <h2 className="text-lg font-bold mb-3">{s.title}</h2>
            {/* Split on blank lines so a long section reads as paragraphs rather than one
                block — HTML collapses the newlines in the source string otherwise. */}
            {s.body.split('\n\n').map((para, i) => (
              <p key={i} className="text-slate-600 leading-relaxed mb-3 last:mb-0">{para.trim()}</p>
            ))}
          </section>
        ))}

        <div className="border-t border-slate-200 pt-8 flex flex-wrap gap-6 text-sm text-slate-400">
          <Link href="/extension-privacy" className="hover:text-slate-700">Chrome Extension Privacy</Link>
          <Link href="/terms" className="hover:text-slate-700">Terms of Service</Link>
          <Link href="/refund-policy" className="hover:text-slate-700">Refund Policy</Link>
        </div>
      </div>
    </div>
  )
}

