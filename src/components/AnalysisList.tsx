import { Bookmark } from 'lucide-react'
import { gameById } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { card, focusRing } from '../styles/ui.ts'
import type { AnalysisRecord } from '../types/index.ts'

export function AnalysisList({ items }: { items: AnalysisRecord[] }) {
  const { openReport, savedIds, toggleSaved } = useAppState()

  if (items.length === 0) {
    return (
      <p className={`${card} px-4 py-6 text-sm text-muted`}>
        No sample analyses in this view.
      </p>
    )
  }

  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const game = gameById(item.gameId)
        const saved = savedIds.includes(`analysis:${item.id}`)
        return (
          <li key={item.id} className={`${card} px-4 py-3`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: game.accent }} />
                {game.name}
              </span>
              <span>{item.dateLabel}</span>
              <span className="rounded-full border border-line px-2 py-0.5 text-accent-soft">
                {item.category}
              </span>
            </div>
            <div className="mt-2 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{item.title}</p>
                <p className="mt-1 text-sm leading-6 text-muted">{item.insight}</p>
              </div>
              <button
                type="button"
                aria-pressed={saved}
                aria-label={saved ? 'Remove from saved' : 'Save analysis'}
                className={cn('mt-0.5 text-muted hover:text-ink', focusRing, saved && 'text-accent-soft')}
                onClick={() => toggleSaved(`analysis:${item.id}`)}
              >
                <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
              </button>
            </div>
            <button
              type="button"
              className={`mt-3 text-sm font-medium text-accent-soft hover:text-ink ${focusRing}`}
              onClick={() => openReport(item.id)}
            >
              View Report
            </button>
          </li>
        )
      })}
    </ul>
  )
}
