import { Link } from 'react-router-dom'
import { ArrowRight, LoaderCircle, Users } from 'lucide-react'
import { useSocialOverview } from '../hooks/useSocialOverview.ts'
import { getInitials } from '../lib/username.ts'
import { card, focusRing } from '../styles/ui.ts'
import { Avatar } from './Avatar.tsx'
import { games } from '../data/library.ts'
import { usePresence } from '../context/PresenceContext.tsx'
import { PresenceIndicator } from './PresenceIndicator.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'

export function FriendsPanel({ variant = 'rail' }: { variant?: 'rail' | 'page' }) {
  const { overview, loading, error } = useSocialOverview()
  const { getPresence, getPresenceActivity } = usePresence()
  const { getDisplayName, getNickname } = useFriendNicknames()
  const friends = variant === 'rail' ? overview.friends.slice(0, 6) : overview.friends
  return (
    <aside className={`${card} p-3`}>
      <div className="mb-2 flex items-center justify-between px-2">
        <h2 className="text-sm font-medium text-ink">Friends</h2>
        <Link className={`inline-flex items-center gap-1 text-[11px] text-accent-soft hover:text-ink ${focusRing}`} to="/friends">See all <ArrowRight size={12} /></Link>
      </div>
      {loading ? <p className="flex items-center gap-2 px-2 py-4 text-xs text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading friends…</p> : null}
      {!loading && error ? <p role="alert" className="px-2 py-3 text-xs text-rose-300">Friends could not be loaded.</p> : null}
      {!loading && !error && friends.length ? (
        <ul className="space-y-1">
          {friends.map((friend) => {
            const mainGame = friend.games.find((item) => item.is_main) ?? friend.games[0]
            const displayName = getDisplayName(friend.id, friend.username)
            const nickname = getNickname(friend.id)
            return (
              <li key={friend.id}>
                <Link to={`/players/${encodeURIComponent(friend.username)}`} className={`flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-white/[0.04] ${focusRing}`}>
                  <Avatar initials={getInitials(displayName)} avatarUrl={friend.avatar_url} size="sm" apxFallback />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate text-sm text-ink">{displayName}</span>
                      {nickname && nickname.toLowerCase() !== friend.display_name.toLowerCase() ? <span className="truncate text-[10px] text-muted">({friend.display_name})</span> : null}
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[11px] text-muted">{mainGame ? games.find((game) => game.id === mainGame.game_id)?.shortName ?? mainGame.game_id : 'No main game selected'}</span>
                      <PresenceIndicator status={getPresence(friend.id)} compact activityLabel={getPresenceActivity(friend.id)} />
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : null}
      {!loading && !error && friends.length === 0 ? (
        <div className="px-2 py-5 text-center">
          <Users size={18} className="mx-auto text-muted" />
          <p className="mt-2 text-xs text-muted">Your APX friends will appear here.</p>
          <Link className={`mt-2 inline-block text-xs text-accent-soft hover:text-ink ${focusRing}`} to="/social">Find players</Link>
        </div>
      ) : null}
    </aside>
  )
}
