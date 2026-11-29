import { ChevronDown } from 'lucide-react'
import { gameById, games } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { focusRing } from '../styles/ui.ts'

export function GameSwitcher({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { selectedGameId, selectGame } = useAppState()
  const selected = gameById(selectedGameId)

  return (
    <div className="relative">
      <button
        type="button"
        className={`inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink transition-colors hover:border-accent-soft/40 ${focusRing}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={onToggle}
      >
        <span className="h-2 w-2 rounded-full" style={{ background: selected.accent }} />
        <span className="hidden max-w-[9rem] truncate sm:inline">{selected.name}</span>
        <ChevronDown size={14} className="text-muted" />
      </button>
      {open ? (
        <ul
          role="listbox"
          aria-label="Select a game"
          className="absolute right-0 z-30 mt-2 w-60 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-xl"
        >
          {games.map((game) => {
            const active = game.id === selectedGameId
            return (
              <li key={game.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-white/5',
                    focusRing,
                    active ? 'text-ink' : 'text-muted',
                  )}
                  onClick={() => {
                    selectGame(game.id)
                    onToggle()
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: game.accent }} />
                  <span className="min-w-0">
                    <span className="block truncate text-ink">{game.name}</span>
                    <span className="block text-[11px] text-muted">{game.genre}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
