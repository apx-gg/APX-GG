import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { LoaderCircle, MessageCircle, UserPlus } from 'lucide-react'
import { Avatar } from './Avatar.tsx'
import { DefaultProfileBanner } from './DefaultProfileBanner.tsx'
import { getBannerImageUrl } from '../lib/banner.ts'
import { getInitials } from '../lib/username.ts'
import { getPublicPlayer, getRelationshipStatus, sendFriendRequest, type PlayerProfile, type RelationshipStatus } from '../services/social.ts'
import { startDirectConversation } from '../services/directMessages.ts'
import { useAuth } from '../context/AuthContext.tsx'
import { primaryButton, secondaryButton } from '../styles/ui.ts'

const OPEN_CARD_EVENT = 'apx-player-hover-card-open'

type Props = {
  playerId: string
  username: string
  displayName: string
  avatarUrl: string | null
  children: ReactNode
}

export function PlayerHoverCard({ playerId, username, displayName, avatarUrl, children }: Props) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [player, setPlayer] = useState<PlayerProfile | null>(null)
  const [status, setStatus] = useState<RelationshipStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const timer = useRef<number | null>(null)
  const loaded = useRef(false)

  useEffect(() => {
    function closeWhenAnotherCardOpens(event: Event) {
      const otherPlayerId = (event as CustomEvent<string>).detail
      if (otherPlayerId === playerId) return
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = null
      setOpen(false)
    }

    window.addEventListener(OPEN_CARD_EVENT, closeWhenAnotherCardOpens)
    return () => {
      window.removeEventListener(OPEN_CARD_EVENT, closeWhenAnotherCardOpens)
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [playerId])

  function closeSoon() {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(false), 180)
  }

  async function showCard(element: HTMLElement) {
    if (timer.current !== null) window.clearTimeout(timer.current)
    const rect = element.getBoundingClientRect()
    const width = Math.min(288, window.innerWidth - 24)
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
    const top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 310))
    setPosition({ top, left })
    window.dispatchEvent(new CustomEvent(OPEN_CARD_EVENT, { detail: playerId }))
    setOpen(true)
    if (!user || user.id === playerId || loaded.current) return
    loaded.current = true
    try {
      const [profileResult, relationship] = await Promise.all([
        getPublicPlayer(username),
        getRelationshipStatus(user.id, playerId),
      ])
      setPlayer(profileResult)
      setStatus(relationship)
    } catch {
      setError('Player details could not be loaded.')
      loaded.current = false
    }
  }

  async function act() {
    if (!user || !player || busy) return
    setBusy(true)
    setError(null)
    try {
      if (status === 'friends') {
        const conversationId = await startDirectConversation(player.id)
        navigate(`/messages?thread=${encodeURIComponent(conversationId)}`)
        setOpen(false)
      } else if (status === 'none') {
        await sendFriendRequest(player.id)
        setStatus('outgoing_request')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That action could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="relative inline-flex w-full min-w-0" onMouseEnter={(event) => void showCard(event.currentTarget)} onMouseLeave={closeSoon} onFocus={(event) => void showCard(event.currentTarget)} onBlur={closeSoon}>
      {children}
    </div>
    {open && playerId !== user?.id ? createPortal(
      <section role="dialog" aria-label={`${displayName}'s player profile`} onMouseEnter={() => { if (timer.current !== null) window.clearTimeout(timer.current) }} onMouseLeave={closeSoon}
        className="apx-player-hover-enter fixed z-[120] w-[min(18rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg border border-line bg-card shadow-2xl"
        style={{ top: position.top, left: position.left }}>
        <div className="relative h-20 overflow-hidden">
          {player?.banner_url ? <img src={getBannerImageUrl(player.banner_url)} alt="" className="h-full w-full object-cover" /> : <DefaultProfileBanner className="h-full w-full" />}
          <div className="absolute -bottom-4 left-3 rounded-full border-2 border-card"><Avatar initials={getInitials(displayName)} avatarUrl={player?.avatar_url ?? avatarUrl} size="sm" apxFallback /></div>
        </div>
        <div className="px-3 pb-3 pt-6">
          <p className="truncate text-xs font-semibold text-ink">{displayName}</p>
          <p className="truncate text-[10px] text-muted">@{player?.username ?? username}</p>
          <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-[10px] leading-4 text-muted">{player?.bio?.trim() || 'No bio added yet.'}</p>
          {user && player ? <div className="mt-2">
            {status === 'none' ? <button type="button" disabled={busy} onClick={() => void act()} className={`${primaryButton} h-7 px-2 text-[10px]`}>{busy ? <LoaderCircle size={11} className="animate-spin" /> : <UserPlus size={11} />} Add friend</button>
              : status === 'friends' ? <button type="button" disabled={busy} onClick={() => void act()} className={`${secondaryButton} h-7 px-2 text-[10px]`}>{busy ? <LoaderCircle size={11} className="animate-spin" /> : <MessageCircle size={11} />} Message</button>
                : status === 'outgoing_request' ? <span className="text-[10px] text-muted">Request sent</span>
                  : status === 'incoming_request' ? <span className="text-[10px] text-muted">Friend request received</span>
                    : status === null ? <span className="inline-flex items-center gap-1 text-[10px] text-muted"><LoaderCircle size={10} className="animate-spin" /> Checking connection</span>
                      : <span className="text-[10px] text-muted">Profile unavailable</span>}
          </div> : null}
          {error ? <p role="alert" className="mt-2 text-[10px] text-rose-300">{error}</p> : null}
        </div>
      </section>, document.body) : null}
  </>
}
