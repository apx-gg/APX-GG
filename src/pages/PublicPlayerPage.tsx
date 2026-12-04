import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Check, LoaderCircle, MessageCircle, Shield, ShieldCheck, UserMinus, UserPlus, X } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PresenceIndicator } from '../components/PresenceIndicator.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { useSocialOverview } from '../hooks/useSocialOverview.ts'
import { usePresence } from '../context/PresenceContext.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'
import { loadEquippedProfileBanner, loadFeaturedAchievements, type FeaturedAchievement } from '../services/economy.ts'
import { startDirectConversation } from '../services/directMessages.ts'
import { ProfileIdentityPreview } from '../components/ProfileIdentityPreview.tsx'
import { ProfileShowcaseModules } from '../components/ProfileShowcaseModules.tsx'
import { DEFAULT_PROFILE_STUDIO_SETTINGS, loadProfileStudioSettings, type ProfileStudioSettings } from '../services/profileStudio.ts'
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
  const [equippedBanner, setEquippedBanner] = useState<string | null>(null)
  const [featuredAwards, setFeaturedAwards] = useState<FeaturedAchievement[]>([])
  const [profileAppearance, setProfileAppearance] = useState<ProfileStudioSettings>(DEFAULT_PROFILE_STUDIO_SETTINGS)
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
    void loadPublicTeam(player.team_badge_team_id).then((team) => { if (active) setTeamBadge(team?.visibility === 'public' && team.roster_visibility === 'public' ? team : null) }).catch(() => { if (active) setTeamBadge(null) })
    return () => { active = false }
  }, [player?.team_badge_team_id])

  useEffect(() => {
    let active = true
    setEquippedBanner(null)
    setFeaturedAwards([])
    setProfileAppearance(DEFAULT_PROFILE_STUDIO_SETTINGS)
    if (!player?.id) return () => { active = false }
    void loadEquippedProfileBanner(player.id).then((url) => { if (active) setEquippedBanner(url) }).catch(() => { if (active) setEquippedBanner(null) })
    void loadFeaturedAchievements(player.id).then((awards) => { if (active) setFeaturedAwards(awards) }).catch(() => { if (active) setFeaturedAwards([]) })
    void loadProfileStudioSettings(player.id).then((appearance) => { if (active) setProfileAppearance(appearance) }).catch(() => { if (active) setProfileAppearance(DEFAULT_PROFILE_STUDIO_SETTINGS) })
    return () => { active = false }
  }, [player?.id])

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
  const mainGame = player?.games.find((game) => game.is_main) ?? player?.games[0]
  const mainGameName = mainGame ? games.find((game) => game.id === mainGame.game_id)?.name ?? null : null
  const badgeContent = teamBadge && profileAppearance.module_visibility.team_badge ? <Link to={`/teams/${teamBadge.id}`} title={`${teamBadge.name} team badge`} aria-label={`Open ${teamBadge.name} public team`} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/15 bg-black/25 px-1.5 py-1 text-[9px] font-semibold" style={{ color: teamBadge.accent_color }}>{teamBadge.avatar_url ? <img src={teamBadge.avatar_url} alt="" className="h-4 w-4 rounded object-cover" /> : null}<span>{teamBadge.tag}</span></Link> : null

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
          <section className="overflow-hidden rounded-2xl">
            <ProfileIdentityPreview profile={player} appearance={profileAppearance} mode="visitor" showBiography={false} presence={<PresenceIndicator status={getPresence(player.id)} activityLabel={getPresenceActivity(player.id)} />} badge={badgeContent} gameLabel={mainGameName} bannerUrlOverride={player.banner_url || equippedBanner} displayNameOverride={playerDisplayName} secondaryDisplayName={playerNickname && playerNickname.toLowerCase() !== player.display_name.toLowerCase() ? player.display_name : null} />
            <div className="-mt-px flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border border-t-0 border-line bg-card p-4 sm:px-5">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} /> APX player</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
                {isOwnProfile ? (
                  <Link to="/profile" className={secondaryButton}>Open Profile Studio</Link>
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
                <button type="button" className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-rose-300" disabled={busy} onClick={() => void runAction(() => blockPlayer(player.id), 'Player blocked. Requests and friendship removed.', 'blocked')}>
                  <Shield size={13} /> Block player
                </button>
              ) : null}
            </div>
          </section>

          <div className="mt-4"><ProfileShowcaseModules bio={player.bio} favoriteGames={player.games} team={teamBadge} achievements={featuredAwards} appearance={profileAppearance} mode="visitor" /></div>
        </>
      ) : null}
      {error ? <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
    </div>
  )
}
