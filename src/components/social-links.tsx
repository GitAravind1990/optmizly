import { SOCIAL_PROFILES, type SocialId } from '@/lib/site-schema'

/** Keyed by id so a profile added to the list without an icon is a compile error. */
const ICONS: Record<SocialId, string> = {
  linkedin:
    'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  x: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.253 5.622 5.91-5.622Zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  youtube:
    'M5 4h14a5 5 0 0 1 5 5v6a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5Zm4.6 4.4v7.2l6.2-3.6-6.2-3.6Z',
  instagram:
    'M7 0h10a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7Zm0 2.2A4.8 4.8 0 0 0 2.2 7v10A4.8 4.8 0 0 0 7 21.8h10a4.8 4.8 0 0 0 4.8-4.8V7A4.8 4.8 0 0 0 17 2.2H7Zm5 3.6a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 0 1 0-12.4Zm0 2.2a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm6.4-3.9a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z',
  facebook:
    'M12 0a12 12 0 0 1 1.9 23.85V15.5h2.75l.55-3.5h-3.300V9.700c0-1 .5-1.9 2-1.9h1.5V4.8S16 4.55 14.700 4.55c-2.75 0-4.55 1.65-4.55 4.700V12H7.100v3.5h3.050v8.350A12 12 0 0 1 12 0Z',
}

/** The company's profiles as a row of icons. */
export function SocialLinks() {
  return (
    <>
      {SOCIAL_PROFILES.map(p => (
        <a
          key={p.id}
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-slate-400 hover:text-slate-700 transition-colors"
          aria-label={`Optmizly on ${p.name}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
            <path d={ICONS[p.id]} />
          </svg>
        </a>
      ))}
    </>
  )
}
