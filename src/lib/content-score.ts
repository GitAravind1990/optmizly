/**
 * How the Content Analyzer's overall score is made: the one copy of the dimensions, their
 * weights and the grade bands.
 *
 * The model judges the eight dimensions; the arithmetic happens here. The weights used to be
 * display text typed into the dashboard and the exports while the model picked its own overall
 * score, never having been told them — so the breakdown described a calculation nobody did.
 *
 * Imported by client and server code, so nothing server-only belongs here.
 */
/** How much of the submitted text the model reads. /methodology prints this figure. */
export const CONTENT_ANALYSED_CHARS = 5_000

/** The date /methodology prints. Move it when the scoring of either tool changes. */
export const METHODOLOGY_UPDATED = '2026-12-18'

export const SCORE_DIMS = [
  { key: 'technical_seo',           label: 'Technical SEO',       shortLabel: 'Technical SEO',     weight: 10 },
  { key: 'on_page_seo',             label: 'On-Page SEO',         shortLabel: 'On-Page SEO',       weight: 20 },
  { key: 'entity_optimization',     label: 'Entity Optimization', shortLabel: 'Entity Optim.',     weight: 15 },
  { key: 'eeat_signals',            label: 'E-E-A-T Signals',     shortLabel: 'E-E-A-T Signals',   weight: 15 },
  { key: 'semantic_richness',       label: 'Semantic Richness',   shortLabel: 'Semantic Richness', weight: 10 },
  { key: 'llm_citation_triggers',   label: 'LLM Citation',        shortLabel: 'LLM Citation',      weight: 20 },
  { key: 'structured_data',         label: 'Structured Data',     shortLabel: 'Structured Data',   weight: 5 },
  { key: 'authority_reinforcement', label: 'Authority',           shortLabel: 'Authority',         weight: 5 },
] as const

/** Highest first; a score takes the first band it reaches. */
export const GRADE_BANDS = [
  { grade: 'S', min: 90 },
  { grade: 'A', min: 80 },
  { grade: 'B', min: 70 },
  { grade: 'C', min: 55 },
  { grade: 'D', min: 0 },
] as const

export type Grade = (typeof GRADE_BANDS)[number]['grade']

export const gradeFor = (score: number): Grade =>
  GRADE_BANDS.find(b => score >= b.min)?.grade ?? 'D'

/**
 * Clean dimension scores plus the overall and grade they produce.
 *
 * Returns null if any dimension is missing or not a number. A reply cut off mid-JSON is
 * repaired upstream and arrives well-formed with fields absent, and counting those as zero
 * would hand someone a low score for our own failure.
 */
export function scoreContent(raw: unknown): {
  scores: Record<string, number>
  overall: number
  grade: Grade
} | null {
  if (raw === null || typeof raw !== 'object') return null
  const scores: Record<string, number> = {}
  let sum = 0
  for (const { key, weight } of SCORE_DIMS) {
    const v = (raw as Record<string, unknown>)[key]
    // Models sometimes quote a number. Number('') and Number(null) are 0, so check first.
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
    if (!Number.isFinite(n)) return null
    scores[key] = Math.round(Math.min(100, Math.max(0, n)))
    sum += scores[key] * weight
  }
  const overall = Math.round(sum / 100)
  return { scores, overall, grade: gradeFor(overall) }
}
