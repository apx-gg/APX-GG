import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, LoaderCircle, MessageCircle, Shield, ShieldCheck, UserMinus, UserPlus, X } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar.tsx'
import { GameMark } from '../components/GameMark.tsx'
import { PresenceIndicator } from '../components/PresenceIndicator.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { useSocialOverview } from '../hooks/useSocialOverview.ts'
import { usePresence } from '../context/PresenceContext.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'
import { formatLastPlayed } from '../lib/gameTime.ts'
import { getInitials } from '../lib/username.ts'
import { getBannerImageUrl } from '../lib/banner.ts'
import { startDirectConversation } from '../services/directMessages.ts'
import { DefaultProfileBanner } from '../components/DefaultProfileBanner.tsx'
import { games } from '../data/library.ts'
import { card, primaryButton, secondaryButton } from '../styles/ui.ts'
import { loadPublicTeam, type PublicTeamProfile } from '../services/teams.ts'
import {
  acceptFriendRequest,
  blockPlayer,
  cancelFriendRequest,
  declineFriendRequest,
  getPublicPlayer,
  getRelationshipStatus,
  removeFriend,
  sendFriendRequest,
  unblockPlayer,
  type PlayerProfile,
  type RelationshipStatus,
} from '../services/social.ts'

export function PublicPlayerPage() {
  const { username = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { getPresence, getPresenceActivity } = usePresence()
  const { getDisplayName, getNickname } = useFriendNicknames()
  const { overview, loading: socialLoading, refresh: refreshSocial } = useSocialOverview()
  const [player, setPlayer] = useState<PlayerProfile | null>(null)
  const [status, setStatus] = useState<RelationshipStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [teamBadge, setTeamBadge] = useState<PublicTeamProfile | null>(null)
  const ownBlock = Boolean(player && overview.blocked.some((item) => item.id === player.id))
  const isOwnProfile = Boolean(user && player && user.id === player.id)
  const playerDisplayName = player ? getDisplayName(player.id, player.display_name) : ''
  const playerNickname = player ? getNickname(player.id) : null

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    void getPublicPlayer(username).then(async (nextPlayer) => {
      if (!active) return
      setPlayer(nextPlayer)
      if (nextPlayer && user && nextPlayer.id !== user.id) {
        try {
          const nextStatus = await getRelationshipStatus(user.id, nextPlayer.id)
          if (active) setStatus(nextStatus)
        } catch (cause) {
          if (active) setError(cause instanceof Error ? cause.message : 'Could not load this player’s connection status.')
        }
      } else {
        setStatus(nextPlayer ? 'self' : null)
      }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load this player.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [username, user])

  useEffect(() => {
    let active = true
    setTeamBadge(null)
    if (!player?.team_badge_team_id) return () => { active = false }
    void loadPublicTeam(player.team_badge_team_id).then((team) => { if (active) setTeamBadge(team?.roster_visibility === 'public' ? team : null) }).catch(() => { if (active) setTeamBadge(null) })
    return () => { active = false }
  }, [player?.team_badge_team_id])

  useEffect(() => {
    if (socialLoading || !user || !player || isOwnProfile) return
    let active = true
    const friend = overview.friends.some((item) => item.id === player.id)
    const incomingRequest = overview.incoming.some((item) => item.player.id === player.id)
    const outgoingRequest = overview.outgoing.some((item) => item.player.id === player.id)
    const ownBlock = overview.blocked.some((item) => item.id === player.id)
    if (friend) setStatus('friends')
    else if (incomingRequest) setStatus('incoming_request')
    else if (outgoingRequest) setStatus('outgoing_request')
    else if (ownBlock) setStatus('blocked')
    else {
      void getRelationshipStatus(user.id, player.id)
        .then((nextStatus) => { if (active) setStatus(nextStatus) })
        .catch(() => { if (active) setStatus('none') })
    }
    return () => { active = false }
  }, [isOwnProfile, overview, player, socialLoading, user])

  async function runAction(action: () => Promise<void>, message: string, nextStatus?: RelationshipStatus) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
      if (nextStatus) setStatus(nextStatus)
      await refreshSocial()
      setNotice(message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That action could not be completed.')
      if (/cannot receive|blocked|unavailable/i.test(cause instanceof Error ? cause.message : '')) setStatus('blocked')
      await refreshSocial()
    } finally {
      setBusy(false)
    }
  }

  async function openMessages() {
    if (!player || status !== 'friends') return
    setBusy(true)
    setError(null)
    try {
      const conversationId = await startDirectConversation(player.id)
      navigate(`/messages?thread=${encodeURIComponent(conversationId)}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this conversation.')
    } finally {
      setBusy(false)
    }
  }

  const incoming = overview.incoming.find((request) => request.player.id === player?.id)
  const outgoing = overview.outgoing.find((request) => request.player.id === player?.id)

  return (
    <div className="mx-auto max-w-5xl">
      <button type="button" className="mb-4 inline-flex items-center gap-2 text-sm text-muted transition hover:text-ink" onClick={() => navigate(-1)}><ArrowLeft size={15} /> Back</button>
      {loading ? <div className="flex items-center gap-2 py-10 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" /> Loading player profile…</div> : null}
      {!loading && !player ? (
        <section className={`${card} p-6`}>
          <PageHeader eyebrow="APX SOCIAL" title="Player not found" description="This username does not match an APX player profile." />
          <Link className={secondaryButton} to="/social">Back to discovery</Link>
        </section>
      ) : null}
      {!loading && player ? (
        <>
          <section className={`${card} overflow-hidden`}>
            {player.banner_url ? (
              <div
                className="h-28 bg-cover bg-center sm:h-40"
                style={{ backgroundImage: `linear-gradient(90deg, rgba(11,11,15,.25), rgba(11,11,15,.04)), url("${getBannerImageUrl(player.banner_url)}")` }}
                role="img"
                aria-label={`${playerDisplayName}'s profile banner`}
              />
            ) : <DefaultProfileBanner className="h-28 sm:h-40" />}
            <div className="px-4 pb-5 sm:px-7 sm:pb-6">
              <div className="-mt-9 w-fit rounded-full border-4 border-card sm:-mt-11"><Avatar initials={getInitials(playerDisplayName || player.username)} avatarUrl={player.avatar_url} size="lg" apxFallback /></div>
              <div className="mt-6">
                <p className="text-sm text-muted">@{player.username}</p>
                <h1 className="mt-0.5 flex min-w-0 items-baseline gap-2">
                  <span className="truncate text-xl font-semibold text-ink sm:text-2xl">{playerDisplayName}</span>
                  {playerNickname && playerNickname.toLowerCase() !== player.display_name.toLowerCase() ? <span className="truncate text-xs font-normal text-muted">({player.display_name})</span> : null}
                  {teamBadge ? <Link to={`/teams/${teamBadge.id}`} title={`${teamBadge.name} team badge`} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-background/80 px-1.5 py-1 align-middle text-[10px] font-semibold text-muted hover:border-accent/40 hover:text-ink">{teamBadge.avatar_url ? <img src={teamBadge.avatar_url} alt="" className="h-4 w-4 rounded object-cover"/> : <span style={{ color: teamBadge.accent_color }}>{teamBadge.tag}</span>}<span>{teamBadge.tag}</span></Link> : null}
                </h1>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} /> On APX since {new Date(player.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
                  <PresenceIndicator status={getPresence(player.id)} activityLabel={getPresenceActivity(player.id)} />
                </div>
                {isOwnProfile ? (
                  <Link to="/profile" className={secondaryButton}>Edit profile settings</Link>
                ) : status === 'none' ? (
                  <button type="button" className={primaryButton} disabled={busy} onClick={() => void runAction(() => sendFriendRequest(player.id), 'Friend request sent.', 'outgoing_request')}>
                    {busy ? <LoaderCircle size={15} className="animate-spin" /> : <UserPlus size={15} />} Add friend
                  </button>
                ) : status === 'incoming_request' && incoming ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={primaryButton} disabled={busy} onClick={() => void runAction(() => acceptFriendRequest(incoming.id), 'You are now friends.', 'friends')}><Check size={15} /> Accept request</button>
                    <button type="button" className={secondaryButton} disabled={busy} onClick={() => void runAction(() => declineFriendRequest(incoming.id), 'Friend request declined.', 'none')}><X size={15} /> Decline</button>
                  </div>
                ) : status === 'outgoing_request' ? (
                  <button type="button" className={secondaryButton} disabled={busy || !outgoing} onClick={() => outgoing && void runAction(() => cancelFriendRequest(outgoing.id), 'Friend request canceled.', 'none')}>Request sent · Cancel</button>
                ) : status === 'friends' ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={primaryButton} disabled={busy} onClick={() => void openMessages()}><MessageCircle size={15} /> Message</button>
                    <button type="button" className={secondaryButton} disabled={busy} onClick={() => void runAction(() => removeFriend(player.id), 'Friend removed.', 'none')}><UserMinus size={15} /> Friends · Remove</button>
                  </div>
                ) : status === null ? (
                  <span className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-2 text-xs text-muted"><LoaderCircle size={13} className="animate-spin" /> Checking connection</span>
                ) : ownBlock ? (
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => void runAction(() => unblockPlayer(player.id), 'Player unblocked.', 'none')}><ShieldCheck size={15} /> Unblock</button>
                ) : <span className="rounded-full border border-line px-3 py-2 text-xs text-muted"><Shield size={13} className="mr-1 inline" /> Blocked</span>}
              </div>
              {!isOwnProfile && status !== 'blocked' ? (
                <button type="button" className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-rose-300" disabled={busy} onClick={() => void runAction(() => blockPlayer(player.id), 'Player blocked. Requests and friendship removed.', 'blocked')}>
                  <Shield size={13} /> Block player
                </button>
              ) : null}
            </div>
          </section>

          {player.bio?.trim() ? (
            <section className="mt-5">
              <div className="mb-3"><p className="text-[11px] font-medium tracking-[0.14em] text-accent-soft">PLAYER PROFILE</p><h2 className="mt-1 text-lg font-semibold text-ink">About</h2></div>
              <div className={`${card} p-4`}><p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted">{player.bio}</p></div>
            </section>
          ) : null}

          <section className="mt-5">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div><p className="text-[11px] font-medium tracking-[0.14em] text-accent-soft">GAMING PROFILE</p><h2 className="mt-1 text-lg font-semibold text-ink">Selected games</h2></div>
              {isOwnProfile ? <Link to="/profile" className="text-xs text-accent-soft hover:text-ink">Manage games</Link> : null}
            </div>
            {player.games.length ? (
              <ul className="grid gap-3 sm:grid-cols-2">
                {player.games.map((game) => {
                  const catalogGame = games.find((item) => item.id === game.game_id)
                  if (!catalogGame) return null
                  return (
                    <li key={game.game_id} className={`${card} flex gap-3 p-4`}>
                      <GameMark gameId={game.game_id} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-semibold text-ink">{catalogGame.name}</h3>{game.is_main ? <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] text-accent-soft">Main game</span> : null}</div>
                        <p className="mt-1 text-xs text-muted">{formatLastPlayed(game.last_played_at)}</p>
                        {game.platform ? <p className="mt-2 text-xs text-muted">{game.platform}</p> : null}
                        {game.in_game_username ? <p className="mt-1 truncate text-xs text-muted">In-game: {game.in_game_username}</p> : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : <div className={`${card} px-4 py-8 text-center`}><p className="text-sm font-medium text-ink">No games selected yet</p><p className="mt-1 text-sm text-muted">This player has not added games to their profile.</p></div>}
          </section>
        </>
      ) : null}
      {error ? <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
    </div>
  )
}
