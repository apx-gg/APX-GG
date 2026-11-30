import { gameById } from '../data/library.ts'

export function GameSwitcher() {
  const currentGame = gameById('siege')

  return (
    <div
      className="inline-flex min-w-0 items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink"
      title="Automatic game detection will be available in the APX desktop app."
      aria-label={`Current game: ${currentGame.name}. Automatic detection is planned for the APX desktop app.`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: currentGame.accent }} />
      <span className="hidden max-w-[9rem] truncate sm:inline">{currentGame.name}</span>
    </div>
  )
}
