/** A stored idea's keyword numbers, as the screen and the exports may show them. */
export type IdeaNumbers = { searchVolume: number | null; difficulty: number | null; cpc: number | null }

type StoredIdea = { searchVolume: number; difficulty: number; cpc: number | null; metricsReal: boolean }

/**
 * The only reader of a stored idea. Where DataForSEO had nothing on a keyword, ideas used to
 * keep the AI's guess at its volume, difficulty and CPC, flagged `metricsReal: false`. Those
 * read as null here. The columns cannot be null, so a new unmeasured idea stores 0.
 */
export const readIdea = <T extends StoredIdea>(idea: T): Omit<T, keyof IdeaNumbers> & IdeaNumbers => ({
  ...idea,
  searchVolume: idea.metricsReal ? idea.searchVolume : null,
  difficulty: idea.metricsReal && idea.difficulty ? idea.difficulty : null,
  cpc: idea.metricsReal ? idea.cpc : null,
})
