import { useEffect, useMemo, useState, type RefObject } from 'react'
import { Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Avatar } from './Avatar.tsx'
import { useAppState } from '../context/AppState.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { analyses, games } from '../data/library.ts'
import { navigation } from '../layout/navigation.ts'
import { getInitials } from '../lib/username.ts'
import { cn } from '../lib/cn.ts'
import { focusRing } from '../styles/ui.ts'
import { searchPlayers, type PlayerProfile } from '../services/social.ts'
import { usePresence } from '../context/PresenceContext.tsx'
import { PresenceIndicator } from './PresenceIndicator.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'

type Hit = {
  id: string
  group: string
  label: string
  hint: string
  to: string
  gameId?: (typeof games)[number]['id']
  reportId?: string
  player?: PlayerProfile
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
  const { user } = useAuth()
  const { getPresence, getPresenceActivity } = usePresence()
  const { getDisplayName, getNickname } = useFriendNicknames()
  const [playerHits, setPlayerHits] = useState<PlayerProfile[]>([])
  const [searchError, setSearchError] = useState(false)
  const [searching, setSearching] = useState(false)
  const needle = query.trim().toLowerCase()

  useEffect(() => {
    if (!user || needle.length < 2) {
      setPlayerHits([])
      setSearching(false)
      setSearchError(false)
      return
    }
    let active = true
    setSearching(true)
    setSearchError(false)
    const timeout = window.setTimeout(() => {
      void searchPlayers(needle, user.id, 5)
        .then((players) => { if (active) setPlayerHits(players) })
        .catch(() => { if (active) setSearchError(true) })
        .finally(() => { if (active) setSearching(false) })
    }, 250)
    return () => { active = false; window.clearTimeout(timeout) }
  }, [needle, user])

  const hits = useMemo<Hit[]>(() => {
    if (!needle) return []
    const found: Hit[] = []
    for (const game of games) {
      if (`${game.name} ${game.shortName}`.toLowerCase().includes(needle)) {
        found.push({ id: `game-${game.id}`, group: 'Games', label: game.name, hint: 'Select on the dashboard', to: '/', gameId: game.id })
      }
    }
    for (const item of analyses) {
      if (`${item.title} ${item.category}`.toLowerCase().includes(needle)) {
        found.push({ id: item.id, group: 'Analyses', label: item.title, hint: `${item.category} · sample`, to: '/history', reportId: item.id })
      }
    }
    for (const item of navigation) {
      if (item.label.toLowerCase().includes(needle)) found.push({ id: item.to, group: 'Pages', label: item.label, hint: item.section, to: item.to })
    }
    for (const player of playerHits) {
      found.push({
        id: player.id,
        group: 'Players',
        label: getDisplayName(player.id, player.display_name),
        hint: `${getNickname(player.id) ? `${player.display_name} · ` : ''}@${player.username}`,
        to: `/players/${encodeURIComponent(player.username)}`,
        player,
      })
    }
    return found.slice(0, 10)
  }, [getDisplayName, getNickname, needle, playerHits])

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
        onChange={(event) => { onQuery(event.target.value); onOpen() }}
        onFocus={onOpen}
        placeholder="Search games, clips, or players"
        aria-label="Search games, clips, or players"
        className={`h-10 w-full rounded-full border border-line bg-surface pl-9 pr-14 text-sm text-ink outline-none transition-colors placeholder:text-muted focus:border-accent ${focusRing}`}
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 py-0.5 text-[10px] text-muted sm:inline">⌘K</kbd>
      {open && needle ? (
        <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-xl border border-line bg-card shadow-xl">
          {searching ? <p className="px-3 py-3 text-sm text-muted">Searching APX players…</p> : null}
          {!searching && searchError ? <p className="px-3 py-3 text-sm text-rose-300">Player search is temporarily unavailable.</p> : null}
          {!searching && !searchError && hits.length === 0 ? <p className="px-3 py-3 text-sm text-muted">No matching games, clips, pages, or players.</p> : null}
          {hits.length ? (
            <ul className="max-h-80 overflow-y-auto py-1">
              {hits.map((hit) => (
                <li key={`${hit.group}-${hit.id}`}>
                  <button type="button" className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-white/5', focusRing)} onClick={() => choose(hit)}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      {hit.player ? <Avatar initials={getInitials(hit.label)} avatarUrl={hit.player.avatar_url} size="sm" apxFallback /> : null}
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate text-ink">{hit.label}</span>
                          {hit.player && getNickname(hit.player.id) && getNickname(hit.player.id)!.toLowerCase() !== hit.player.display_name.toLowerCase() ? <span className="truncate text-[10px] text-muted">({hit.player.display_name})</span> : null}
                        </span>
                        <span className="block truncate text-[11px] text-muted">{hit.hint}</span>
                        {hit.player ? <span className="mt-1 block"><PresenceIndicator status={getPresence(hit.player.id)} activityLabel={getPresenceActivity(hit.player.id)} /></span> : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] tracking-wide text-muted">{hit.group}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
