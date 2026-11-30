import { useEffect, useState } from 'react'
import { Check, LoaderCircle, ShieldCheck, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import type { ReactNode } from 'react'
import { PageHeader } from '../components/PageHeader.tsx'
import { PlayerTile } from '../components/PlayerTile.tsx'
import { useSocialOverview } from '../hooks/useSocialOverview.ts'
import { blockPlayer, acceptFriendRequest, cancelFriendRequest, declineFriendRequest, removeFriend, unblockPlayer } from '../services/social.ts'
import { primaryButton, secondaryButton } from '../styles/ui.ts'

type Tab = 'friends' | 'requests' | 'blocked'

export function FriendsPage() {
  const { overview, loading, error, refresh } = useSocialOverview()
  const [searchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const [tab, setTab] = useState<Tab>(requestedTab === 'requests' ? 'requests' : 'friends')
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (requestedTab === 'requests') setTab('requests')
  }, [requestedTab])

  async function act(id: string, action: () => Promise<void>, success: string) {
    setBusy(id)
    setActionError(null)
    setNotice(null)
    try {
      await action()
      await refresh()
      setNotice(success)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'That action could not be completed.')
      await refresh()
    } finally {
      setBusy(null)
    }
  }

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'friends', label: 'Friends', count: overview.friends.length },
    { id: 'requests', label: 'Requests', count: overview.incoming.length + overview.outgoing.length },
    { id: 'blocked', label: 'Blocked', count: overview.blocked.length },
  ]

  return (
    <div>
      <PageHeader eyebrow="APX SOCIAL" title="Your players" description="Manage friends, pending requests, and the players you have blocked." />
      <div className="mb-5 flex flex-wrap gap-2 rounded-xl border border-line bg-card p-1.5" role="tablist" aria-label="Friend management">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`rounded-lg px-3 py-2 text-sm transition ${tab === item.id ? 'bg-accent-muted text-ink' : 'text-muted hover:bg-white/[0.04] hover:text-ink'}`}>
            {item.label}<span className="ml-2 text-xs text-muted">{item.count}</span>
          </button>
        ))}
      </div>

      {loading ? <div className="flex items-center gap-2 py-8 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" /> Loading your APX Social data…</div> : null}

      {!loading && tab === 'friends' ? (
        overview.friends.length ? (
          <div className="grid max-w-5xl gap-2">
            {overview.friends.map((player) => (
              <PlayerTile key={player.id} player={player} trailing={
                <>
                  <button type="button" className={secondaryButton} disabled={busy === player.id} onClick={() => void act(player.id, () => removeFriend(player.id), 'Friend removed.')}><UserMinus size={14} /> Remove</button>
                  <button type="button" className={`${secondaryButton} border-rose-400/30 text-rose-200 hover:border-rose-300/50`} disabled={busy === player.id} onClick={() => void act(player.id, () => blockPlayer(player.id), 'Player blocked.')}><ShieldCheck size={14} /> Block</button>
                </>
              } />
            ))}
          </div>
        ) : <EmptyState icon={<Users size={20} />} title="Your squad starts here" body="Search APX players by username and send your first friend request." action={<Link className={primaryButton} to="/social"><UserPlus size={14} /> Find players</Link>} />
      ) : null}

      {!loading && tab === 'requests' ? (
        <div className="grid max-w-5xl gap-5">
          <section>
            <h2 className="mb-2 text-sm font-semibold text-ink">Incoming</h2>
            {overview.incoming.length ? <div className="grid gap-2">{overview.incoming.map((request) => (
              <PlayerTile key={request.id} player={request.player} trailing={
                <>
                  <button type="button" className={primaryButton} disabled={busy === request.id} onClick={() => void act(request.id, () => acceptFriendRequest(request.id), 'Friend request accepted.')}><Check size={14} /> Accept</button>
                  <button type="button" className={secondaryButton} disabled={busy === request.id} onClick={() => void act(request.id, () => declineFriendRequest(request.id), 'Friend request declined.')}><X size={14} /> Decline</button>
                </>
              } />
            ))}</div> : <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-muted">No incoming requests.</p>}
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-ink">Outgoing</h2>
            {overview.outgoing.length ? <div className="grid gap-2">{overview.outgoing.map((request) => (
              <PlayerTile key={request.id} player={request.player} trailing={<button type="button" className={secondaryButton} disabled={busy === request.id} onClick={() => void act(request.id, () => cancelFriendRequest(request.id), 'Friend request canceled.')}>Request sent · Cancel</button>} />
            ))}</div> : <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-muted">No outgoing requests.</p>}
          </section>
        </div>
      ) : null}

      {!loading && tab === 'blocked' ? (
        overview.blocked.length ? <div className="grid max-w-5xl gap-2">{overview.blocked.map((player) => (
          <PlayerTile key={player.id} player={player} trailing={<button type="button" className={secondaryButton} disabled={busy === player.id} onClick={() => void act(player.id, () => unblockPlayer(player.id), 'Player unblocked. They can send or receive requests again.')}><ShieldCheck size={14} /> Unblock</button>} />
        ))}</div> : <EmptyState icon={<ShieldCheck size={20} />} title="No blocked players" body="Players you block will be listed here. Blocking removes any friendship or pending request between you." />
      ) : null}

      {error || actionError ? <p role="alert" className="mt-4 text-sm text-rose-300">{actionError ?? error}</p> : null}
      {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
    </div>
  )
}

function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center">
      <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent-soft">{icon}</span>
      <p className="mt-3 text-sm font-medium text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-5 text-muted">{body}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  )
}
