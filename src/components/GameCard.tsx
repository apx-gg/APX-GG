import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { focusRing } from '../styles/ui.ts'
import type { Game } from '../types/index.ts'

export function GameCard({ game }: { game: Game }) {
  const { selectedGameId, selectGame } = useAppState()
  const selected = selectedGameId === game.id

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => selectGame(game.id)}
      className={cn(
        'flex h-full flex-col items-start rounded-xl border bg-card p-4 text-left transition-colors',
        focusRing,
        selected ? 'border-accent' : 'border-line hover:border-[#3A3A48]',
      )}
    >
      <span className="h-1 w-8 rounded-full" style={{ background: game.accent }} />
      <span className="mt-4 text-[11px] tracking-wide text-muted">{game.genre}</span>
      <span className="mt-1 text-sm font-medium text-ink">{game.name}</span>
      <span className="mt-1 text-xs leading-5 text-muted">{game.blurb}</span>
      <span className={cn('mt-3 text-[11px]', selected ? 'text-accent-soft' : 'text-transparent')}>
        Selected
      </span>
    </button>
  )
}
