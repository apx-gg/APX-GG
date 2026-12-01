import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { ArrowUpRight, Check, ChevronDown, Gamepad2, LoaderCircle, MessageCircle, MoreHorizontal, Search, ShieldCheck, Star, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { Avatar } from '../components/Avatar.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { PresenceIndicator } from '../components/PresenceIndicator.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'
import { usePresence } from '../context/PresenceContext.tsx'
import { games } from '../data/library.ts'
import { getInitials } from '../lib/username.ts'
import { useSocialOverview } from '../hooks/useSocialOverview.ts'
import { startDirectConversation } from '../services/directMessages.ts'
import { acceptFriendRequest, blockPlayer, cancelFriendRequest, declineFriendRequest, removeFriend, setFriendFavorite, unblockPlayer, type PlayerProfile } from '../services/social.ts'
import { inviteTeamMember, loadFriendTeamBadges, loadTeams } from '../services/teams.ts'
import type { Team } from '../services/teams.ts'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

type Tab = 'all' | 'online' | 'recent' | 'favorites' | 'requests' | 'blocked'
type TeamOption = Team & { membership: { role: string }; member_count: number }
const tabs: { id: Tab; label: string }[] = [
  { id: 'all', label: 'All Friends' }, { id: 'online', label: 'Online' }, { id: 'recent', label: 'Recently Active' },
  { id: 'favorites', label: 'Favorites' }, { id: 'requests', label: 'Requests' }, { id: 'blocked', label: 'Blocked' },
]

export function FriendsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { overview, loading, error, refresh } = useSocialOverview()
  const { getPresence, getPresenceActivity } = usePresence()
  const { getDisplayName, getNickname } = useFriendNicknames()
  const [searchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const [tab, setTab] = useState<Tab>(requestedTab === 'requests' ? 'requests' : 'all')
  const [search, setSearch] = useState('')
  const [gameFilter, setGameFilter] = useState('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [teamBadges, setTeamBadges] = useState<Map<string, { id: string; name: string; tag: string; accent_color: string; avatar_url: string | null }>>(new Map())
  const [inviteTarget, setInviteTarget] = useState<PlayerProfile | null>(null)
  const [inviteTeams, setInviteTeams] = useState<TeamOption[]>([])
  const [inviteTeamId, setInviteTeamId] = useState('')
  const [inviteRole, setInviteRole] = useState('player')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true
    void loadFriendTeamBadges(overview.friends).then((badges) => { if (active) setTeamBadges(badges) }).catch(() => { if (active) setTeamBadges(new Map()) })
    return () => { active = false }
  }, [overview.friends])

  const onlineCount = overview.friends.filter((friend) => isOnline(getPresence(friend.id))).length
  const requestCount = overview.incoming.length + overview.outgoing.length
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const matchesText = (player: PlayerProfile) => !normalizedSearch || `${getDisplayName(player.id, player.display_name)} ${player.display_name} ${player.username}`.toLocaleLowerCase().includes(normalizedSearch)
  const friends = useMemo(() => {
    const friendsToShow = overview.friends.filter((friend) => {
      if (!matchesText(friend)) return false
      const selectedGame = friend.games.find((game) => game.is_main) ?? friend.games[0]
      if (gameFilter !== 'all' && !friend.games.some((game) => game.game_id === gameFilter)) return false
      const status = getPresence(friend.id)
      if (tab === 'online' && !isOnline(status)) return false
      if (tab === 'favorites' && !overview.favoriteIds.includes(friend.id)) return false
      if (tab === 'recent') {
        const lastPlayed = Math.max(...friend.games.map((game) => Date.parse(game.last_played_at ?? '')).filter(Number.isFinite), 0)
        const recentGameActivity = lastPlayed > 0 && now - lastPlayed <= 30 * 24 * 60 * 60_000
        if (!isOnline(status) && status !== 'away' && !recentGameActivity) return false
      }
      return Boolean(selectedGame || gameFilter === 'all')
    })
    return friendsToShow.sort((left, right) => {
      if (tab !== 'recent') return presenceRank(getPresence(left.id)) - presenceRank(getPresence(right.id))
      const leftActivity = Math.max(...left.games.map((game) => Date.parse(game.last_played_at ?? '')).filter(Number.isFinite), 0)
      const rightActivity = Math.max(...right.games.map((game) => Date.parse(game.last_played_at ?? '')).filter(Number.isFinite), 0)
      return presenceRank(getPresence(left.id)) - presenceRank(getPresence(right.id)) || rightActivity - leftActivity
    })
  // Presence is provided by the shared, privacy-aware realtime system.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview.friends, overview.favoriteIds, tab, gameFilter, normalizedSearch, getPresence, getDisplayName, getNickname, now])

  async function act(id: string, action: () => Promise<void>, success: string) {
    setBusy(id); setActionError(null); setNotice(null)
    try { await action(); await refresh(); setNotice(success) }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'That action could not be completed.'); await refresh() }
    finally { setBusy(null) }
  }

  async function openMessages(friend: PlayerProfile) {
    setBusy(friend.id); setActionError(null)
    try {
      const threadId = await startDirectConversation(friend.id)
      navigate(`/messages?thread=${encodeURIComponent(threadId)}`)
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not open this conversation.') }
    finally { setBusy(null) }
  }

  async function openTeamInvite(friend: PlayerProfile) {
    setActionError(null)
    try {
      const teams = await loadTeams(user?.id ?? '') as TeamOption[]
      const available = teams.filter((team) => ['owner', 'coach'].includes(team.membership.role))
      if (!available.length) { setNotice('You need owner or coach access to invite players to a team.'); return }
      setInviteTeams(available); setInviteTeamId(available[0].id); setInviteTarget(friend)
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not load your teams.') }
  }

  async function sendTeamInvite() {
    if (!inviteTarget || !inviteTeamId) return
    setInviteBusy(true); setActionError(null)
    try {
      await inviteTeamMember(inviteTeamId, inviteTarget.username, inviteRole)
      setInviteTarget(null); setNotice(`Team invitation sent to ${getDisplayName(inviteTarget.id, inviteTarget.display_name)}.`)
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not send the team invitation.') }
    finally { setInviteBusy(false) }
  }

  const uniqueGames = [...new Set(overview.friends.flatMap((friend) => friend.games.map((game) => game.game_id)))]
  const counts: Record<Tab, number> = {
    all: overview.friends.length, online: onlineCount,
    recent: overview.friends.filter((friend) => isOnline(getPresence(friend.id)) || getPresence(friend.id) === 'away' || friend.games.some((game) => Number.isFinite(Date.parse(game.last_played_at ?? '')) && now - Date.parse(game.last_played_at ?? '') <= 30 * 24 * 60 * 60_000)).length,
    favorites: overview.friends.filter((friend) => overview.favoriteIds.includes(friend.id)).length,
    requests: requestCount, blocked: overview.blocked.length,
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="APX SOCIAL" title="Friends" description="Your squad, their presence, and the games you play together." />
      <div className="mb-4 flex justify-end"><Link to="/social" className={`${secondaryButton} text-xs`}><UserPlus size={14} /> Discover players</Link></div>
      <section className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3" aria-label="Friend summary">
        <Stat label="Friends" value={overview.friends.length} icon={<Users size={16} />} />
        <Stat label="Online" value={onlineCount} icon={<span className="h-2 w-2 rounded-full bg-emerald-400" />} />
        <Stat label="Pending requests" value={requestCount} icon={<UserPlus size={16} />} />
      </section>

      <section className={`${card} mb-4 p-3 sm:p-4`}>
        <div className="flex flex-col gap-3 md:flex-row">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search friends by display name or username</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className={`${field} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search friends by name or username" />
          </label>
          <label className="relative md:w-64">
            <span className="sr-only">Filter friends by game</span>
            <Gamepad2 size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <select className={`${field} appearance-none pl-9 pr-9`} value={gameFilter} onChange={(event) => setGameFilter(event.target.value)}>
              <option value="all">All games</option>
              {uniqueGames.map((id) => <option key={id} value={id}>{games.find((game) => game.id === id)?.name ?? id}</option>)}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
          </label>
        </div>
      </section>

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line pb-px" role="tablist" aria-label="Friend categories">
        {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`relative shrink-0 rounded-t-lg px-3 py-2.5 text-xs font-medium transition hover:bg-white/[0.035] sm:text-sm ${tab === item.id ? 'text-accent-soft' : 'text-muted hover:text-ink'}`}>
          {item.label}<span className={`ml-2 text-[10px] ${tab === item.id ? 'text-accent-soft' : 'text-muted'}`}>{counts[item.id]}</span>
          {tab === item.id ? <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" /> : null}
        </button>)}
      </div>

      {loading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading friends">{Array.from({ length: 6 }, (_, index) => <div key={index} className={`${card} h-40 animate-pulse bg-white/[0.025]`} />)}</div> : null}
      {!loading && error ? <section className={`${card} p-5`}><p role="alert" className="text-sm text-rose-300">{error}</p><button className={`${secondaryButton} mt-3`} onClick={() => void refresh()}>Try again</button></section> : null}

      {!loading && !error && ['all', 'online', 'recent', 'favorites'].includes(tab) ? (
        friends.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {friends.map((friend) => {
            const mainGame = friend.games.find((game) => game.is_main) ?? friend.games[0]
            const game = mainGame ? games.find((item) => item.id === mainGame.game_id) : null
            const displayName = getDisplayName(friend.id, friend.username)
            const nickname = getNickname(friend.id)
            const badge = teamBadges.get(friend.id)
            const favorite = overview.favoriteIds.includes(friend.id)
            return <article key={friend.id} className={`${card} group min-w-0 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-white/15 hover:bg-[#202023] motion-reduce:transform-none motion-reduce:transition-none`}>
              <div className="flex items-start gap-3">
                <Link to={`/players/${encodeURIComponent(friend.username)}`} aria-label={`View ${displayName}'s profile`} className={`shrink-0 rounded-full ${focusRing}`}><Avatar initials={getInitials(displayName)} avatarUrl={friend.avatar_url} size="md" apxFallback /></Link>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Link to={`/players/${encodeURIComponent(friend.username)}`} className="truncate text-sm font-semibold text-ink hover:text-accent-soft">{displayName}</Link>
                    {favorite ? <Star size={13} fill="currentColor" className="shrink-0 text-accent-soft" aria-label="Favorite friend" /> : null}
                    {badge ? <Link to={`/teams/${badge.id}`} title={`${badge.name} public team`} aria-label={`View ${badge.name} team`} className="inline-flex h-5 shrink-0 items-center gap-1 rounded border border-line bg-background px-1 text-[9px] font-semibold text-muted transition hover:border-accent/50 hover:text-ink">{badge.avatar_url ? <img src={badge.avatar_url} alt="" className="h-3.5 w-3.5 rounded-sm object-cover" /> : null}<span style={{ color: badge.accent_color }}>{badge.tag}</span></Link> : null}
                    <span className="ml-auto"><MoreMenu friend={friend} favorite={favorite} busy={busy === friend.id} onFavorite={() => void act(friend.id, () => setFriendFavorite(user?.id ?? '', friend.id, !favorite), favorite ? 'Removed from favorites.' : 'Added to favorites.')} onRemove={() => { if (window.confirm(`Remove ${displayName} from your friends?`)) void act(friend.id, () => removeFriend(friend.id), 'Friend removed.') }} onBlock={() => { if (window.confirm(`Block ${displayName}? This removes the friendship and pending requests.`)) void act(friend.id, () => blockPlayer(friend.id), 'Player blocked.') }} /></span>
                  </div>
                  <p className="truncate text-xs text-muted">@{friend.username}{nickname && nickname.toLowerCase() !== friend.display_name.toLowerCase() ? <span> · {friend.display_name}</span> : null}</p>
                </div>
              </div>
              <div className="mt-4 flex min-w-0 items-center justify-between gap-2 border-t border-line/70 pt-3">
                <PresenceIndicator status={getPresence(friend.id)} activityLabel={getPresenceActivity(friend.id)} />
                <div className="min-w-0 text-right">
                  {game ? <p className="truncate text-[11px] text-ink">{game.shortName}{mainGame.platform ? <span className="text-muted"> · {mainGame.platform}</span> : null}</p> : <p className="text-[11px] text-muted">No game selected</p>}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button type="button" className={`${primaryButton} w-full justify-center px-2`} disabled={busy === friend.id} onClick={() => void openMessages(friend)}><MessageCircle size={14} /> Message</button>
                <button type="button" title="Invite to team" className={`${secondaryButton} w-full justify-center px-2`} disabled={busy === friend.id} onClick={() => void openTeamInvite(friend)}><UserPlus size={14} /> Invite</button>
                <Link to={`/players/${encodeURIComponent(friend.username)}`} className={`${secondaryButton} w-full justify-center px-2`} aria-label={`View ${displayName}'s profile`}><ArrowUpRight size={14} /> Profile</Link>
              </div>
            </article>
          })}
        </div> : <EmptyState icon={tab === 'favorites' ? <Star size={20} /> : <Users size={20} />} title={tab === 'favorites' ? 'No favorite friends yet' : tab === 'online' ? 'No friends online right now' : tab === 'recent' ? 'No recent activity yet' : overview.friends.length ? 'No friends match these filters' : 'Your squad starts here'} body={tab === 'favorites' ? 'Use More actions on a friend card to keep your favorites close.' : overview.friends.length ? 'Try a different search or game filter.' : 'Search APX players and send your first friend request.'} action={!overview.friends.length ? <Link className={primaryButton} to="/social"><UserPlus size={14} /> Find players</Link> : undefined} />
      ) : null}

      {!loading && !error && tab === 'requests' ? <div className="grid gap-5 lg:grid-cols-2">
        <RequestSection title="Incoming" empty="No incoming requests." players={overview.incoming.map((request) => ({ id: request.id, player: request.player }))}>
          {(request) => <><button type="button" className={primaryButton} disabled={busy === request.id} onClick={() => void act(request.id, () => acceptFriendRequest(request.id), 'Friend request accepted.')}><Check size={14} /> Accept</button><button type="button" className={secondaryButton} disabled={busy === request.id} onClick={() => void act(request.id, () => declineFriendRequest(request.id), 'Friend request declined.')}><X size={14} /> Decline</button></>}
        </RequestSection>
        <RequestSection title="Outgoing" empty="No outgoing requests." players={overview.outgoing.map((request) => ({ id: request.id, player: request.player }))}>
          {(request) => <button type="button" className={secondaryButton} disabled={busy === request.id} onClick={() => void act(request.id, () => cancelFriendRequest(request.id), 'Friend request canceled.')}>Request sent · Cancel</button>}
        </RequestSection>
      </div> : null}

      {!loading && !error && tab === 'blocked' ? overview.blocked.length ? <div className="grid gap-2 sm:grid-cols-2">{overview.blocked.filter(matchesText).map((player) => <div key={player.id} className={`${card} flex items-center gap-3 p-3`}><Avatar initials={getInitials(player.display_name)} avatarUrl={player.avatar_url} size="sm" apxFallback /><div className="min-w-0 flex-1"><p className="truncate text-sm text-ink">{player.display_name}</p><p className="truncate text-xs text-muted">@{player.username}</p></div><button type="button" className={secondaryButton} disabled={busy === player.id} onClick={() => void act(player.id, () => unblockPlayer(player.id), 'Player unblocked. They can send or receive requests again.')}><ShieldCheck size={14} /> Unblock</button></div>)}</div> : <EmptyState icon={<ShieldCheck size={20} />} title="No blocked players" body="Players you block will be listed here. Blocking removes any friendship or pending request between you." /> : null}

      {actionError ? <p role="alert" className="mt-4 text-sm text-rose-300">{actionError}</p> : null}
      {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}

      {inviteTarget ? <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteTarget(null) }}><section role="dialog" aria-modal="true" aria-labelledby="friend-team-invite-title" className="w-full max-w-md rounded-xl border border-line bg-card p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3"><div><h2 id="friend-team-invite-title" className="text-base font-semibold">Invite to a team</h2><p className="mt-1 text-sm text-muted">Send {getDisplayName(inviteTarget.id, inviteTarget.display_name)} a team invitation.</p></div><button type="button" className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Close" onClick={() => setInviteTarget(null)}><X size={16} /></button></div>
        <label className="mt-5 block space-y-1 text-xs text-muted">Team<select className={field} value={inviteTeamId} onChange={(event) => setInviteTeamId(event.target.value)}>{inviteTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
        <label className="mt-3 block space-y-1 text-xs text-muted">Roster role<select className={field} value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}>{['player', 'substitute', 'trialist', 'analyst'].map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryButton} onClick={() => setInviteTarget(null)}>Cancel</button><button type="button" className={primaryButton} disabled={!inviteTeamId || inviteBusy} onClick={() => void sendTeamInvite()}>{inviteBusy ? <LoaderCircle size={14} className="animate-spin" /> : <UserPlus size={14} />} Send invite</button></div>
      </section></div> : null}
    </div>
  )
}

function isOnline(status: string) { return status !== 'offline' && status !== 'away' }
function presenceRank(status: string) { return isOnline(status) ? 0 : status === 'away' ? 1 : 2 }

function Stat({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <div className={`${card} flex items-center gap-3 px-4 py-3`}><span className="grid h-8 w-8 place-items-center rounded-lg border border-accent/20 bg-accent/[0.08] text-accent-soft">{icon}</span><span><span className="block text-lg font-semibold leading-5 text-ink">{value}</span><span className="text-[11px] text-muted">{label}</span></span></div>
}

function MoreMenu({ friend, favorite, busy, onFavorite, onRemove, onBlock }: { friend: PlayerProfile; favorite: boolean; busy: boolean; onFavorite: () => void; onRemove: () => void; onBlock: () => void }) {
  const [open, setOpen] = useState(false)
  return <div className="relative">
    <button type="button" aria-label={`More actions for ${friend.display_name}`} aria-expanded={open} className="grid h-8 w-8 place-items-center rounded-lg text-muted opacity-100 transition hover:bg-white/[0.06] hover:text-ink sm:opacity-70 sm:group-hover:opacity-100" onClick={() => setOpen(!open)}><MoreHorizontal size={17} /></button>
    {open ? <><button type="button" className="fixed inset-0 z-10 cursor-default" aria-label="Close actions" onClick={() => setOpen(false)} /><div className="absolute right-0 top-9 z-20 w-48 rounded-lg border border-line bg-[#171719] p-1 shadow-xl">
      <MenuItem icon={<Star size={14} />} disabled={busy} onClick={() => { setOpen(false); onFavorite() }}>{favorite ? 'Remove favorite' : 'Add to favorites'}</MenuItem>
      <MenuItem icon={<UserMinus size={14} />} disabled={busy} onClick={() => { setOpen(false); onRemove() }}>Remove friend</MenuItem>
      <MenuItem icon={<ShieldCheck size={14} />} disabled={busy} onClick={() => { setOpen(false); onBlock() }} danger>Block player</MenuItem>
    </div></> : null}
  </div>
}

function MenuItem({ icon, children, onClick, disabled, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return <button type="button" disabled={disabled} onClick={onClick} className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-white/[0.06] disabled:opacity-50 ${danger ? 'text-rose-300' : 'text-muted hover:text-ink'}`}>{icon}{children}</button>
}

function RequestSection({ title, empty, players, children }: { title: string; empty: string; players: { id: string; player: PlayerProfile }[]; children: (request: { id: string; player: PlayerProfile }) => ReactNode }) {
  return <section><h2 className="mb-2 text-sm font-semibold text-ink">{title}<span className="ml-2 text-xs font-normal text-muted">{players.length}</span></h2>{players.length ? <div className="grid gap-2">{players.map((request) => <div key={request.id} className={`${card} flex flex-wrap items-center gap-3 p-3`}><Avatar initials={getInitials(request.player.display_name)} avatarUrl={request.player.avatar_url} size="sm" apxFallback /><div className="min-w-0 flex-1"><p className="truncate text-sm text-ink">{request.player.display_name}</p><p className="truncate text-xs text-muted">@{request.player.username}</p></div><div className="flex gap-2">{children(request)}</div></div>)}</div> : <p className="rounded-lg border border-dashed border-line px-3 py-4 text-sm text-muted">{empty}</p>}</section>
}

function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return <div className={`${card} border-dashed px-4 py-12 text-center`}><span className="mx-auto grid h-10 w-10 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent-soft">{icon}</span><p className="mt-3 text-sm font-medium text-ink">{title}</p><p className="mx-auto mt-1 max-w-sm text-sm leading-5 text-muted">{body}</p>{action ? <div className="mt-4 flex justify-center">{action}</div> : null}</div>
}
