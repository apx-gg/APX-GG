import type { Game } from '../types/index.ts'

export function GameCover({ game, size = 'md' }: { game: Game; size?: 'sm' | 'md' }) {
  const sizeClass = size === 'sm' ? 'h-[3.4rem] w-10' : 'h-20 w-14'

  return (
    <span
      className={`relative grid shrink-0 place-items-end overflow-hidden rounded-lg border border-white/10 p-1.5 shadow-lg ${sizeClass}`}
      style={{ background: `linear-gradient(155deg, ${game.accent}B8, var(--apx-surface) 78%)` }}
      aria-label={`${game.name} cover`}
      title={game.name}
    >
      {game.coverImage ? (
        <img className="absolute inset-0 h-full w-full object-cover" src={game.coverImage} alt="" loading="lazy" />
      ) : (
        <span className="absolute inset-0 opacity-60" style={{ background: `radial-gradient(circle at 30% 20%, ${game.accent}, transparent 58%)` }} />
      )}
    </span>
  )
}
