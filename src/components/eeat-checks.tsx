import { POINTS_LABEL, type EeatCheckResult } from '@/lib/eeat-rubric'

const TONE: Record<EeatCheckResult['points'], string> = {
  0: 'bg-red-50 text-red-700',
  1: 'bg-amber-50 text-amber-700',
  2: 'bg-emerald-50 text-emerald-700',
}

/** The four checks behind one signal's score, with the words that earned the points. */
export function EeatChecks({ checks }: { checks: EeatCheckResult[] }) {
  return (
    <ul className="mt-3 space-y-2.5">
      {checks.map(c => (
        <li key={c.id} className="text-xs leading-relaxed">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-700">{c.label}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[c.points]}`}>
              {POINTS_LABEL[c.points]}
            </span>
          </div>
          {c.quote && <p className="mt-0.5 break-words text-slate-500">&ldquo;{c.quote}&rdquo;</p>}
        </li>
      ))}
    </ul>
  )
}
