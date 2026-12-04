import type { CSSProperties } from 'react'
import { Award } from 'lucide-react'
import { Link } from 'react-router-dom'
import { GameMark } from './GameMark.tsx'
import { games } from '../data/library.ts'
import { formatLastPlayed } from '../lib/gameTime.ts'
import type { ProfileGame } from '../services/social.ts'
import type { FeaturedAchievement } from '../services/economy.ts'
import type { PublicTeamProfile } from '../services/teams.ts'
import type { ProfileStudioSettings } from '../services/profileStudio.ts'

type Props = {
  bio: string | null
  favoriteGames: ProfileGame[]
  team: PublicTeamProfile | null
  achievements: FeaturedAchievement[]
  appearance: ProfileStudioSettings
  mode: 'editor' | 'visitor'
  onEditAbout?: () => void
}

export function ProfileShowcaseModules({ bio, favoriteGames, team, achievements, appearance, mode, onEditAbout }: Props) {
  const ordered = appearance.module_order.flatMap((moduleId) => {
    if (!appearance.module_visibility[moduleId]) return []
    if (moduleId === 'about' && (bio?.trim() || mode === 'editor')) return ['about'] as const
    if (moduleId === 'favorite_games' && favoriteGames.length) return ['favorite_games'] as const
    if (moduleId === 'team_badge' && team?.roster_visibility === 'public') return ['team_badge'] as const
    if (moduleId === 'achievements' && achievements.length) return ['achievements'] as const
    return []
  })
  const style = { '--profile-accent': appearance.accent_color } as CSSProperties

  return (
    <div className={`apx-profile-modules apx-profile-layout-${appearance.layout}`} style={style}>
      {ordered.map((moduleId) => {
        if (moduleId === 'about') return (
          <section key={moduleId} className="apx-profile-module">
            <p className="apx-profile-module-label">ABOUT</p>
            {bio?.trim()
              ? <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink">{bio}</p>
              : <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted">Your introduction will appear here.</p>{onEditAbout ? <button type="button" onClick={onEditAbout} className="text-xs text-accent-soft hover:text-ink">Add biography</button> : null}</div>}
            {mode === 'editor' && bio?.trim() && onEditAbout ? <button type="button" onClick={onEditAbout} className="mt-3 text-[10px] text-accent-soft hover:text-ink">Edit biography</button> : null}
          </section>
        )
        if (moduleId === 'favorite_games') return (
          <section key={moduleId} className="apx-profile-module">
            <div className="flex items-center justify-between gap-2"><div><p className="apx-profile-module-label">GAMING PROFILE</p><h2 className="mt-1 text-sm font-semibold text-ink">Favorite games</h2></div></div>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {favoriteGames.map((game) => {
                const catalogGame = games.find((item) => item.id === game.game_id)
                if (!catalogGame) return null
                return <li key={game.game_id} className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-background/45 p-2.5">
                  <GameMark gameId={game.game_id} size="sm" />
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><h3 className="truncate text-xs font-medium text-ink">{catalogGame.name}</h3>{game.is_main ? <span className="rounded-full bg-accent/10 px-1.5 py-0.5 text-[8px] text-accent-soft">Main</span> : null}</div>
                    {game.last_played_at ? <p className="mt-1 text-[10px] text-muted">{formatLastPlayed(game.last_played_at)}</p> : null}
                    {game.platform ? <p className="mt-1 truncate text-[10px] text-muted">{game.platform}</p> : null}
                  </div>
                </li>
              })}
            </ul>
          </section>
        )
        if (moduleId === 'team_badge' && team) {
          const badge = <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-background/45 px-3 py-2 text-xs font-semibold" style={{ color: team.accent_color }}>
            {team.avatar_url ? <img src={team.avatar_url} alt="" className="h-5 w-5 rounded-sm object-cover" /> : null}<span>{team.tag}</span><span className="font-normal text-muted">{team.name}</span>
          </span>
          return <section key={moduleId} className="apx-profile-module"><p className="apx-profile-module-label">TEAM</p><div className="mt-3">{mode === 'visitor' ? <Link to={`/teams/${team.id}`} aria-label={`Open ${team.name} public team`} className="transition hover:opacity-80">{badge}</Link> : badge}</div></section>
        }
        if (moduleId === 'achievements') return (
          <section key={moduleId} className="apx-profile-module">
            <div className="flex items-center gap-2"><Award size={15} className="text-accent-soft" /><div><p className="apx-profile-module-label">AWARDS</p><h2 className="mt-1 text-sm font-semibold text-ink">Featured achievements</h2></div></div>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {achievements.map((achievement) => <li key={achievement.achievement_id} className="rounded-xl border border-line bg-background/45 p-3"><p className="text-[9px] font-semibold uppercase tracking-widest text-accent-soft">{achievement.rarity}</p><h3 className="mt-1 text-xs font-semibold text-ink">{achievement.name}</h3><p className="mt-1 text-[10px] leading-5 text-muted">{achievement.description}</p></li>)}
            </ul>
          </section>
        )
        return null
      })}
    </div>
  )
}
