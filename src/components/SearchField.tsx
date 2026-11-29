import { Search } from 'lucide-react'
import { useMemo, type RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppState } from '../context/AppState.tsx'
import { analyses, friends, games } from '../data/library.ts'
import { navigation } from '../layout/navigation.ts'
import { cn } from '../lib/cn.ts'
import { focusRing } from '../styles/ui.ts'

type Hit = {
  id: string
  group: string
  label: string
  hint: string
  to: string
  gameId?: (typeof games)[number]['id']
  reportId?: string
}

export function SearchField({
  query,
  onQuery,
  open,
  onOpen,
  inputRef,
}: {
  query: string
  onQuery: (value: string) => void
  open: boolean
  onOpen: () => void
  inputRef: RefObject<HTMLInputElement | null>
}) {
  const navigate = useNavigate()
  const { selectGame, openReport } = useAppState()
  const needle = query.trim().toLowerCase()

  const hits = useMemo<Hit[]>(() => {
    if (!needle) return []
    const found: Hit[] = []
    for (const game of games) {
      if (`${game.name} ${game.shortName}`.toLowerCase().includes(needle)) {
        found.push({
          id: `game-${game.id}`,
          group: 'Games',
          label: game.name,
          hint: 'Select on the dashboard',
          to: '/',
          gameId: game.id,
        })
      }
    }
    for (const item of analyses) {
      if (`${item.title} ${item.category}`.toLowerCase().includes(needle)) {
        found.push({
          id: item.id,
          group: 'Analyses',
          label: item.title,
          hint: `${item.category} · sample`,
          to: '/history',
          reportId: item.id,
        })
      }
    }
    for (const friend of friends) {
      if (friend.username.toLowerCase().includes(needle)) {
        found.push({
          id: friend.id,
          group: 'Players',
          label: friend.username,
          hint: 'Demonstration account',
          to: '/friends',
        })
      }
    }
    for (const item of navigation) {
      if (item.label.toLowerCase().includes(needle)) {
        found.push({
          id: item.to,
          group: 'Pages',
          label: item.label,
          hint: item.section,
          to: item.to,
        })
      }
    }
    return found.slice(0, 8)
  }, [needle])

  function choose(hit: Hit) {
    if (hit.gameId) selectGame(hit.gameId)
    if (hit.reportId) openReport(hit.reportId)
    navigate(hit.to)
    onQuery('')
  }

  return (
    <div className="relative min-w-0 flex-1">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => {
          onQuery(event.target.value)
          onOpen()
        }}
        onFocus={onOpen}
        placeholder="Search games, clips, or players"
        aria-label="Search"
        className={`h-10 w-full rounded-full border border-line bg-surface pl-9 pr-14 text-sm text-ink outline-none transition-colors placeholder:text-muted focus:border-accent ${focusRing}`}
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 py-0.5 text-[10px] text-muted sm:inline">
        ⌘K
      </kbd>
      {open && needle ? (
        <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-xl border border-line bg-card shadow-xl">
          {hits.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted">No matches in the demonstration library.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-white/5',
                      focusRing,
                    )}
                    onClick={() => choose(hit)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-ink">{hit.label}</span>
                      <span className="block truncate text-[11px] text-muted">{hit.hint}</span>
                    </span>
                    <span className="shrink-0 text-[10px] tracking-wide text-muted">{hit.group}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
