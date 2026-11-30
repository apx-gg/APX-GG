import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Gamepad2, LoaderCircle, Plus, Search, Star, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext.tsx'
import { games } from '../data/library.ts'
import { card, field, primaryButton, secondaryButton } from '../styles/ui.ts'
import { addProfileGame, loadProfileGames, removeProfileGame, setMainProfileGame, updateProfileGame, type ProfileGame } from '../services/social.ts'
import type { GameId } from '../types/index.ts'
import { GameCover } from './GameCover.tsx'
import { formatLastPlayed } from '../lib/gameTime.ts'

export function GameManager() {
  const { user } = useAuth()
  const [profileGames, setProfileGames] = useState<ProfileGame[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyGame, setBusyGame] = useState<GameId | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [details, setDetails] = useState<Record<string, { platform: string; username: string }>>({})

  const refresh = useCallback(async () => {
    if (!user) return
    setLoading(true)
    try {
      const rows = await loadProfileGames(user.id)
      setProfileGames(rows)
      setDetails(Object.fromEntries(rows.map((row) => [row.game_id, {
        platform: row.platform ?? '', username: row.in_game_username ?? '',
      }])))
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your games.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => { void refresh() }, [refresh])

  const availableGames = useMemo(() => {
    const selected = new Set(profileGames.map((item) => item.game_id))
    const needle = query.trim().toLowerCase()
    return games.filter((game) => !selected.has(game.id) && (!needle || game.name.toLowerCase().includes(needle)))
  }, [profileGames, query])

  async function addGame(gameId: GameId) {
    if (!user) return
    setBusyGame(gameId)
    setError(null)
    setNotice(null)
    try {
      const becameMain = await addProfileGame(user.id, gameId, profileGames.every((item) => !item.is_main))
      await refresh()
      setNotice(becameMain
        ? `${games.find((item) => item.id === gameId)?.name} added as your main game.`
        : `${games.find((item) => item.id === gameId)?.name} added. Main game selection will be available after the profile-games migration is applied.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this game.')
    } finally {
      setBusyGame(null)
    }
  }

  async function removeGame(game: ProfileGame) {
    if (!user) return
    setBusyGame(game.game_id)
    setError(null)
    setNotice(null)
    try {
      await removeProfileGame(user.id, game.game_id)
      const replacement = game.is_main ? profileGames.find((item) => item.game_id !== game.game_id) : undefined
      if (replacement) await setMainProfileGame(replacement.game_id)
      await refresh()
      setNotice('Game removed from your profile.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove this game.')
    } finally {
      setBusyGame(null)
    }
  }

  async function chooseMain(gameId: GameId) {
    setBusyGame(gameId)
    setError(null)
    try {
      await setMainProfileGame(gameId)
      await refresh()
      setNotice('Main game updated.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not change your main game.')
    } finally {
      setBusyGame(null)
    }
  }

  async function saveDetails(game: ProfileGame) {
    if (!user) return
    const value = details[game.game_id] ?? { platform: '', username: '' }
    setBusyGame(game.game_id)
    setError(null)
    setNotice(null)
    try {
      await updateProfileGame(user.id, game.game_id, {
        platform: value.platform.trim() || null,
        in_game_username: value.username.trim() || null,
        last_played_at: game.last_played_at,
      })
      await refresh()
      setNotice('Game details saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save game details.')
    } finally {
      setBusyGame(null)
    }
  }

  async function markPlayed(game: ProfileGame) {
    if (!user) return
    setBusyGame(game.game_id)
    setError(null)
    try {
      await updateProfileGame(user.id, game.game_id, {
        platform: game.platform,
        in_game_username: game.in_game_username,
        last_played_at: new Date().toISOString(),
      })
      await refresh()
      setNotice('Last played updated.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update last played.')
    } finally {
      setBusyGame(null)
    }
  }

  return (
    <section className={`${card} p-3 sm:p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium tracking-[0.14em] text-accent-soft">PLAYER PROFILE</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Your games</h2>
          <p className="mt-1 text-sm leading-5 text-muted">Choose what you play and add the details other players should see.</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-muted">
          <Gamepad2 size={14} /> {profileGames.length} selected
        </span>
      </div>

      {loading ? (
        <div className="mt-3 flex items-center gap-2 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" /> Loading your games…</div>
      ) : profileGames.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-line px-4 py-4 text-center">
          <p className="text-sm font-medium text-ink">Build your player card</p>
          <p className="mt-1 text-sm text-muted">Select games to help players find teammates with similar interests.</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {profileGames.map((game) => {
            const info = games.find((item) => item.id === game.game_id)
            if (!info) return null
            const value = details[game.game_id] ?? { platform: '', username: '' }
            return (
              <li key={game.game_id} className="rounded-xl border border-line bg-background/70 p-3 sm:p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <GameCover game={info} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{info.name}</p>
                    <p className="mt-0.5 text-xs text-muted">{formatLastPlayed(game.last_played_at)}</p>
                  </div>
                  {game.is_main ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[11px] text-accent-soft"><Star size={12} /> Main game</span>
                  ) : (
                    <button type="button" className="text-xs text-muted transition hover:text-accent-soft" disabled={busyGame !== null} onClick={() => void chooseMain(game.game_id)}>Set as main</button>
                  )}
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-muted">Platform
                    <select className={field} value={value.platform} onChange={(event) => setDetails((current) => ({ ...current, [game.game_id]: { ...value, platform: event.target.value } }))}>
                      <option value="">Choose platform</option><option>PC</option><option>PlayStation</option><option>Xbox</option><option>Nintendo Switch</option><option>Other</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs text-muted">In-game username
                    <input className={field} maxLength={64} value={value.username} placeholder="Optional gamertag" onChange={(event) => setDetails((current) => ({ ...current, [game.game_id]: { ...value, username: event.target.value } }))} />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button type="button" className="text-xs text-muted transition hover:text-ink" disabled={busyGame !== null} onClick={() => void markPlayed(game)}>Mark played now</button>
                  <div className="flex gap-2">
                    <button type="button" className={secondaryButton} disabled={busyGame !== null} onClick={() => void removeGame(game)}><Trash2 size={14} /> Remove</button>
                    <button type="button" className={primaryButton} disabled={busyGame !== null} onClick={() => void saveDetails(game)}>{busyGame === game.game_id ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />} Save details</button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <label className="relative block max-w-lg">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className={`${field} pl-9`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search available games" aria-label="Search available games" />
        </label>
        {availableGames.length ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {availableGames.map((game) => (
              <li key={game.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
                <GameCover game={game} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{game.name}</span>
                <button type="button" className={secondaryButton} disabled={busyGame !== null} onClick={() => void addGame(game.id)}>{busyGame === game.id ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />} Add</button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted">{query ? 'No available game matches that search.' : 'You have selected every game in the current catalog.'}</p>}
      </div>

      <p className="mt-3 text-[11px] leading-4 text-muted">Last played is updated only when you choose “Mark played now.” Automatic activity detection is planned for the APX desktop app and is not active.</p>
      {error ? <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 text-sm text-emerald-300">{notice}</p> : null}
    </section>
  )
}
