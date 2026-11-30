import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { PlayerProfile } from '../services/social.ts'
import { games } from '../data/library.ts'
import { getInitials } from '../lib/username.ts'
import { Avatar } from './Avatar.tsx'
import { GameMark } from './GameMark.tsx'
import { usePresence } from '../context/PresenceContext.tsx'
import { PresenceIndicator } from './PresenceIndicator.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'

export function PlayerTile({ player, trailing }: { player: PlayerProfile; trailing?: ReactNode }) {
  const { getPresence, getPresenceActivity } = usePresence()
  const { getDisplayName, getNickname } = useFriendNicknames()
  const displayName = getDisplayName(player.id, player.display_name || player.username)
  const nickname = getNickname(player.id)
  const mainGame = player.games.find((game) => game.is_main) ?? player.games[0]
  const game = mainGame ? games.find((item) => item.id === mainGame.game_id) : undefined
  return (
    <article className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-line bg-background/70 p-3 transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-accent/35 sm:flex-nowrap">
      <Link to={`/players/${encodeURIComponent(player.username)}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar initials={getInitials(displayName)} avatarUrl={player.avatar_url} apxFallback />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-sm font-medium text-ink">{displayName}</span>
            {nickname && nickname.toLowerCase() !== player.display_name.toLowerCase() ? <span className="truncate text-[10px] text-muted">({player.display_name})</span> : null}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted">@{player.username}</span>
          <span className="mt-1 block"><PresenceIndicator status={getPresence(player.id)} activityLabel={getPresenceActivity(player.id)} /></span>
        </span>
      </Link>
      {game ? (
        <span className="flex max-w-full items-center gap-2 text-xs text-muted sm:w-36">
          <GameMark gameId={mainGame!.game_id} size="sm" />
          <span className="truncate">{game.shortName}</span>
        </span>
      ) : <span className="hidden text-xs text-muted sm:block">No main game selected</span>}
      {trailing ? <div className="ml-auto flex w-full justify-end gap-2 sm:w-auto">{trailing}</div> : null}
    </article>
  )
}
