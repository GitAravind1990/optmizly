/**
 * How well linked a domain is across the web — shown beside the readiness score, never in it.
 *
 * Read from a bundled copy of Common Crawl's domain ranking (harmonic centrality over its web
 * graph), so looking a site up sends its address to nobody. /privacy and the tool's FAQ both
 * promise that. Refresh with `node scripts/build-link-authority.mjs`.
 *
 * SERVER ONLY: the list is 1.4MB.
 */
import data from './data/link-authority.json'

export interface LinkAuthority {
  /** 0-100, or null when the domain is outside the list. Null is not a zero. */
  score: number | null
  level: 'high' | 'medium' | 'unranked'
  rank: number | null
  detail: string
}

/** Hosts whose subdomains belong to strangers. blog.github.io has not earned github.io's links. */
const SHARED_HOSTS = [
  'github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'web.app',
  'firebaseapp.com', 'herokuapp.com', 'onrender.com', 'wixsite.com', 'myshopify.com', 'weebly.com',
  'substack.com', 'medium.com', 'tumblr.com', 'wordpress.com', 'webflow.io', 'notion.site',
  'framer.website', 'square.site', 'amazonaws.com', 'cloudfront.net', 'azurewebsites.net',
]
const isShared = (d: string) => SHARED_HOSTS.includes(d) || /^blogspot\./.test(d)

let ranks: Map<string, number> | null = null

function rankOf(hostname: string): number | null {
  ranks ??= new Map(data.domains.split(' ').map((d, i) => [d, i + 1]))
  const labels = hostname.toLowerCase().replace(/^www\./, '').split('.')
  // The list holds registered domains only, so walk up from the full host to find it.
  for (let i = 0; i < labels.length - 1; i++) {
    const domain = labels.slice(i).join('.')
    if (i > 0 && isShared(domain)) return null
    const rank = ranks.get(domain)
    if (rank) return rank
  }
  return null
}

export function linkAuthority(hostname: string): LinkAuthority {
  const rank = rankOf(hostname)
  if (rank === null) {
    return {
      score: null, level: 'unranked', rank: null,
      detail: 'Not among the 100,000 best-linked domains. That is true of most websites and is not a fault.',
    }
  }
  return {
    // Log scale, because link counts are: #1 is 100, #1,000 is 64, #100,000 is 40.
    score: Math.round(100 - 12 * Math.log10(rank)),
    level: rank <= 1_000 ? 'high' : 'medium',
    rank,
    detail: `Ranked #${rank.toLocaleString('en-US')} of all domains by how well other sites link to it (Common Crawl).`,
  }
}
