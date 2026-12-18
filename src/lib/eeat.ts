// The E-E-A-T analysis engine, shared by the signed-in tool (/api/eeat) and the public
// no-signup one (/api/public/eeat).
//
// Extracted rather than copied for the same reason src/lib/ai-regex.ts exists: two doors
// onto one engine. A duplicated prompt drifts, and then the free tool and the paid tool
// quietly disagree about what a score means — which is worse than having no free tool.

import { AIResponseParseError, callLLM, extractJSON } from './llm'

/** How much of the submitted content reaches the model. Matches the signed-in tool
 *  exactly: the free version must not be a *better* analysis than the paid one, and this
 *  figure is disclosed on the public page rather than silently truncating. */
export const EEAT_ANALYSED_CHARS = 3_000

export interface EeatDimension {
  score: number
  finding: string
}

export interface EeatResult {
  /** The average of the four dimension scores, calculated here and not by the model. */
  overall: number
  summary: string
  dimensions: {
    experience: EeatDimension
    expertise: EeatDimension
    authoritativeness: EeatDimension
    trustworthiness: EeatDimension
  }
  recommendations: string[]
}

const SYSTEM = `You are an E-E-A-T specialist. Analyse the content and return ONLY valid JSON:
{"summary":"","dimensions":{"experience":{"score":0,"finding":""},"expertise":{"score":0,"finding":""},"authoritativeness":{"score":0,"finding":""},"trustworthiness":{"score":0,"finding":""}},"recommendations":[""]}
Rules: all scores 0-100. Score all four dimensions. Do not state an overall score in the summary. recommendations: 5 specific E-E-A-T improvements. All strings concise.`

const DIMENSIONS = ['experience', 'expertise', 'authoritativeness', 'trustworthiness'] as const

/**
 * The finished result from a model reply, or null if any dimension has no usable score.
 *
 * The model used to pick the overall as well, and on 2026-12-18 gave a page 65 overall with
 * parts of 60, 55, 50 and 55 — higher than every one of them. Null rather than zero for a
 * missing score: a truncated reply is repaired upstream and arrives with fields absent, and
 * that is our failure, not the page's.
 */
export function finaliseEeat(raw: unknown): EeatResult | null {
  const r = (raw ?? {}) as Partial<Record<string, unknown>>
  const given = (r.dimensions ?? {}) as Record<string, { score?: unknown; finding?: unknown } | undefined>
  const dimensions = {} as EeatResult['dimensions']
  let sum = 0
  for (const key of DIMENSIONS) {
    const v = given[key]?.score
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
    if (!Number.isFinite(n)) return null
    const score = Math.round(Math.min(100, Math.max(0, n)))
    const finding = given[key]?.finding
    dimensions[key] = { score, finding: typeof finding === 'string' ? finding : '' }
    sum += score
  }
  return {
    overall: Math.round(sum / DIMENSIONS.length),
    summary: typeof r.summary === 'string' ? r.summary : '',
    dimensions,
    recommendations: Array.isArray(r.recommendations)
      ? r.recommendations.filter((x): x is string => typeof x === 'string' && !!x.trim())
      : [],
  }
}

/**
 * Scores content against Google's four E-E-A-T dimensions.
 *
 * Throws on an unreachable provider or an unparseable response — deliberately. The caller
 * decides what that costs: the public route hands the visitor's daily unit back, because
 * charging someone for our own failure is the bug this codebase keeps re-learning.
 */
export async function analyseEeat(content: string, summary?: string): Promise<EeatResult> {
  const raw = await callLLM(
    SYSTEM,
    `Analyse for E-E-A-T.\n<topic>${summary ?? ''}</topic>\n\n<content>\n${content.slice(0, EEAT_ANALYSED_CHARS)}\n</content>`,
    1200
  )
  const result = finaliseEeat(extractJSON(raw))
  // Both callers refund on a throw, and the message asks the user to try again.
  if (!result) throw new AIResponseParseError('E-E-A-T reply came back without all four scores')
  return result
}
