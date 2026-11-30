import { useEffect, useState } from 'react'
import { ArrowRight, Check, LoaderCircle, Search, UserPlus, Users, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader.tsx'
import { PlayerTile } from '../components/PlayerTile.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { useSocialOverview } from '../hooks/useSocialOverview.ts'
import { field, primaryButton, secondaryButton, quietButton } from '../styles/ui.ts'
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  getRelationshipStatus,
  searchPlayers,
  sendFriendRequest,
  type PlayerProfile,
  type RelationshipStatus,
} from '../services/social.ts'

type Tab = 'discover' | 'incoming' | 'outgoing'

export function SocialPage() {
  const { user } = useAuth()
  const { overview, loading: overviewLoading, error: overviewError, refresh } = useSocialOverview()
  const [tab, setTab] = useState<Tab>('discover')
  const [query, setQuery] = useState('')
  const [players, setPlayers] = useState<PlayerProfile[]>([])
  const [statuses, setStatuses] = useState<Record<string, RelationshipStatus>>({})
  const [searching, setSearching] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const needle = query.trim()

  useEffect(() => {
    if (!user || needle.length < 2) {
      setPlayers([])
      setStatuses({})
      setSearching(false)
      return
    }
    let active = true
    setSearching(true)
    setError(null)
    const timer = window.setTimeout(() => {
      void searchPlayers(needle, user.id)
        .then((results) => { if (active) setPlayers(results) })
        .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Player search failed.') })
        .finally(() => { if (active) setSearching(false) })
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [needle, user])

  useEffect(() => {
    if (!user || players.length === 0) return
    let active = true
    void Promise.all(players.map(async (player) => [player.id, await getRelationshipStatus(user.id, player.id)] as const))
      .then((entries) => { if (active) setStatuses(Object.fromEntries(entries)) })
      .catch(() => { if (active) setStatuses({}) })
    return () => { active = false }
  }, [players, user, overview])

  async function runAction(key: string, action: () => Promise<void>, message: string, nextStatus?: RelationshipStatus) {
    setBusy(key)
    setError(null)
    setNotice(null)
    try {
      await action()
      if (nextStatus) setStatuses((current) => ({ ...current, [key]: nextStatus }))
      await refresh()
      setNotice(message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That action could not be completed.')
      if (/cannot receive|blocked|unavailable/i.test(cause instanceof Error ? cause.message : '')) {
        setStatuses((current) => ({ ...current, [key]: 'blocked' }))
      }
      await refresh()
    } finally {
      setBusy(null)
    }
  }

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'discover', label: 'Discover' },
    { id: 'incoming', label: 'Incoming', count: overview.incoming.length },
    { id: 'outgoing', label: 'Outgoing', count: overview.outgoing.length },
  ]

  return (
    <div>
      <PageHeader eyebrow="APX SOCIAL" title="Find your people" description="Search APX players by username, connect with teammates, and build your circle." />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3">
        <p className="text-sm text-muted"><Users size={15} className="mr-2 inline text-accent-soft" />Discover players and manage requests in one place.</p>
        <Link className={`${quietButton} text-accent-soft`} to="/friends">View friends <ArrowRight size={14} /></Link>
      </div>

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label="APX Social sections">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`shrink-0 border-b-2 px-3 py-2.5 text-sm transition ${tab === item.id ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {item.label}{item.count ? <span className="ml-2 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px]">{item.count}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'discover' ? (
        <section>
          <label className="relative block max-w-2xl">
            <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input autoComplete="off" className={`${field} h-12 rounded-xl pl-10 text-base`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by APX username" aria-label="Search players by username" />
          </label>
          <p className="mt-2 text-xs text-muted">Search is case-insensitive. Enter at least 2 characters.</p>
          <div className="mt-5 max-w-4xl space-y-2">
            {searching ? <p className="flex items-center gap-2 py-6 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" /> Searching players…</p> : null}
            {!searching && needle.length > 0 && needle.length < 2 ? <p className="py-6 text-sm text-muted">Keep typing to search APX usernames.</p> : null}
            {!searching && needle.length >= 2 && players.length === 0 && !error ? <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center"><p className="text-sm font-medium text-ink">No players found</p><p className="mt-1 text-sm text-muted">Try a different username.</p></div> : null}
            {players.map((player) => {
              const status = statuses[player.id] ?? null
              const incoming = overview.incoming.find((request) => request.player.id === player.id)
              const outgoing = overview.outgoing.find((request) => request.player.id === player.id)
              return (
                <PlayerTile key={player.id} player={player} trailing={
                  status === 'none' ? (
                    <button type="button" className={primaryButton} disabled={busy === player.id} onClick={() => void runAction(player.id, () => sendFriendRequest(player.id), 'Friend request sent.', 'outgoing_request')}>
                      {busy === player.id ? <LoaderCircle size={14} className="animate-spin" /> : <UserPlus size={14} />} Add friend
                    </button>
                  ) : status === 'incoming_request' && incoming ? (
                    <>
                      <button type="button" className={primaryButton} disabled={busy === player.id} onClick={() => void runAction(player.id, () => acceptFriendRequest(incoming.id), 'You are now friends.', 'friends')}><Check size={14} /> Accept</button>
                      <button type="button" className={secondaryButton} disabled={busy === player.id} onClick={() => void runAction(player.id, () => declineFriendRequest(incoming.id), 'Friend request declined.', 'none')}><X size={14} /> Decline</button>
                    </>
                  ) : status === 'outgoing_request' && outgoing ? (
                    <button type="button" className={secondaryButton} disabled={busy === player.id} onClick={() => void runAction(player.id, () => cancelFriendRequest(outgoing.id), 'Friend request canceled.', 'none')}>Request sent · Cancel</button>
                  ) : status === 'friends' ? <span className="rounded-full border border-emerald-400/30 px-3 py-2 text-xs text-emerald-300">Friends</span>
                    : status === 'blocked' ? <span className="rounded-full border border-line px-3 py-2 text-xs text-muted">Blocked</span>
                      : <span className="rounded-full border border-line px-3 py-2 text-xs text-muted">Loading status…</span>
                } />
              )
            })}
          </div>
        </section>
      ) : null}

      {tab === 'incoming' ? (
        <section className="max-w-4xl space-y-2">
          {overviewLoading ? <p className="py-6 text-sm text-muted">Loading incoming requests…</p> : overview.incoming.length ? overview.incoming.map((request) => (
            <PlayerTile key={request.id} player={request.player} trailing={
              <>
                <button type="button" className={primaryButton} disabled={busy === request.id} onClick={() => void runAction(request.id, () => acceptFriendRequest(request.id), 'Friend request accepted.')}><Check size={14} /> Accept</button>
                <button type="button" className={secondaryButton} disabled={busy === request.id} onClick={() => void runAction(request.id, () => declineFriendRequest(request.id), 'Friend request declined.')}><X size={14} /> Decline</button>
              </>
            } />
          )) : <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center"><p className="text-sm font-medium text-ink">No incoming requests</p><p className="mt-1 text-sm text-muted">New requests will appear here.</p></div>}
        </section>
      ) : null}

      {tab === 'outgoing' ? (
        <section className="max-w-4xl space-y-2">
          {overviewLoading ? <p className="py-6 text-sm text-muted">Loading sent requests…</p> : overview.outgoing.length ? overview.outgoing.map((request) => (
            <PlayerTile key={request.id} player={request.player} trailing={<button type="button" className={secondaryButton} disabled={busy === request.id} onClick={() => void runAction(request.id, () => cancelFriendRequest(request.id), 'Friend request canceled.')}>Request sent · Cancel</button>} />
          )) : <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center"><p className="text-sm font-medium text-ink">No outgoing requests</p><p className="mt-1 text-sm text-muted">Requests you send will appear here.</p></div>}
        </section>
      ) : null}

      {error || overviewError ? <p role="alert" className="mt-4 text-sm text-rose-300">{error ?? overviewError}</p> : null}
      {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
    </div>
  )
}
