export type GridPoint = {
  lat: number
  lng: number
  row: number
  col: number
}

/** `rank: null` means we looked and the business was not in the top 20. `unchecked` means the
 *  lookup failed, so nothing is known about the point and nothing may be claimed about it. */
export type RankedGridPoint = GridPoint & { rank: number | null; unchecked?: true }

/** What a point is called, printed and coloured, wherever it is drawn. */
export function describePoint(p: Pick<RankedGridPoint, 'rank' | 'unchecked'>): { title: string; text: string; color: string } {
  if (p.unchecked) return { title: 'Could not be checked', text: '?', color: '#cbd5e1' }
  if (p.rank === null) return { title: 'Not in top 20', text: '—', color: '#6b7280' }
  const color = p.rank <= 3 ? '#16a34a' : p.rank <= 7 ? '#ca8a04' : p.rank <= 10 ? '#ea580c' : '#dc2626'
  return { title: `Rank #${p.rank}`, text: String(p.rank), color }
}

export type GridStats = {
  averageRank: number
  topThreePercent: number
  topTenPercent: number
  totalPoints: number
  /** Points whose lookup failed. Left out of every percentage above. */
  uncheckedPoints: number
}

export function generateGrid(
  center: { lat: number; lng: number },
  gridSize: 5 | 7 | 9,
  spacing: number,
  unit: 'miles' | 'km'
): GridPoint[] {
  const spacingKm = unit === 'miles' ? spacing * 1.60934 : spacing
  const half = Math.floor(gridSize / 2)
  const points: GridPoint[] = []

  // cos(lat) correction for longitude degrees per km
  const lngDegPerKm = 1 / (111.32 * Math.cos(center.lat * (Math.PI / 180)))
  const latDegPerKm = 1 / 111.32

  for (let rowOffset = -half; rowOffset <= half; rowOffset++) {
    for (let colOffset = -half; colOffset <= half; colOffset++) {
      points.push({
        lat: center.lat + rowOffset * spacingKm * latDegPerKm,
        lng: center.lng + colOffset * spacingKm * lngDegPerKm,
        row: rowOffset + half,
        col: colOffset + half,
      })
    }
  }

  return points
}

export function getGridStats(results: RankedGridPoint[]): GridStats {
  const totalPoints = results.length
  const uncheckedPoints = results.filter(p => p.unchecked).length
  const checked = totalPoints - uncheckedPoints
  const ranked = results.filter((p): p is RankedGridPoint & { rank: number } => p.rank !== null)

  if (ranked.length === 0) {
    return { averageRank: 0, topThreePercent: 0, topTenPercent: 0, totalPoints, uncheckedPoints }
  }

  const sum = ranked.reduce((acc, p) => acc + p.rank, 0)
  const avgRaw = sum / ranked.length

  return {
    averageRank: Math.round(avgRaw * 10) / 10,
    topThreePercent: Math.round((ranked.filter(p => p.rank <= 3).length / checked) * 100),
    topTenPercent: Math.round((ranked.filter(p => p.rank <= 10).length / checked) * 100),
    totalPoints,
    uncheckedPoints,
  }
}
