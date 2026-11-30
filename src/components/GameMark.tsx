import type { GameId } from '../types/index.ts'
import { games } from '../data/library.ts'

export function GameMark({ gameId, size = 'md' }: { gameId: GameId; size?: 'sm' | 'md' | 'lg' }) {
  const game = games.find((item) => item.id === gameId)
  const gameAccent = game?.accent ?? 'var(--apx-accent)'
  const dimension = size === 'sm' ? 'h-9 w-9 text-[9px]' : size === 'lg' ? 'h-16 w-16 text-sm' : 'h-12 w-12 text-[11px]'
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-xl border border-white/10 font-bold tracking-tight text-white ${dimension}`}
      style={{ background: `linear-gradient(145deg, color-mix(in srgb, ${gameAccent} 35%, transparent), var(--apx-surface) 88%)` }}
      aria-label={game?.name ?? gameId}
      title={game?.name ?? gameId}
    >
      {game?.shortName ?? gameId.toUpperCase()}
    </span>
  )
}
