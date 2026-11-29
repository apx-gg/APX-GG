import { analyses, clips, gameById, games } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'
import type { GameId } from '../types/index.ts'
import { useState } from 'react'
import { Modal } from './Modal.tsx'

export function AnalysisModal() {
  const { analysisPreset, selectedGameId, selectGame, closeAnalysis, openReport } = useAppState()
  const [gameId, setGameId] = useState<GameId>(analysisPreset?.gameId ?? selectedGameId)
  const [clipId, setClipId] = useState<string | null>(analysisPreset?.clipId ?? null)
  const gameClips = clips.filter((clip) => clip.gameId === gameId)
  const clip = gameClips.find((item) => item.id === clipId) ?? null
  const related = clip ? analyses.find((item) => item.clipId === clip.id) : undefined

  function chooseGame(id: GameId) {
    setGameId(id)
    selectGame(id)
    setClipId(null)
  }

  return (
    <Modal title="Analyze gameplay" onClose={closeAnalysis}>
      <p className="text-sm leading-6 text-muted">
        Choose a game and a sample clip. AI analysis is not connected. The notes that appear are
        hand-written demonstration copy, so you can see the shape of a future report.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {games.map((game) => (
          <button
            key={game.id}
            type="button"
            aria-pressed={game.id === gameId}
            className={cn(
              'rounded-full border px-3 py-1.5 text-xs transition-colors',
              focusRing,
              game.id === gameId
                ? 'border-accent bg-accent-muted text-ink'
                : 'border-line text-muted hover:text-ink',
            )}
            onClick={() => chooseGame(game.id)}
          >
            {game.shortName}
          </button>
        ))}
      </div>
      <ul className="mt-4 space-y-2">
        {gameClips.map((item) => {
          const active = item.id === clipId
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setClipId(item.id)}
                className={cn(
                  'w-full rounded-lg border px-3 py-2 text-left transition-colors',
                  focusRing,
                  active ? 'border-accent bg-accent-muted' : 'border-line hover:border-[#3A3A48]',
                )}
              >
                <span className="block text-sm text-ink">{item.title}</span>
                <span className="mt-0.5 block text-[11px] text-muted">
                  {item.duration} · {item.situation}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {clip ? (
        <div className="mt-4 rounded-lg border border-line bg-background p-3">
          <p className="text-[11px] font-medium tracking-[0.14em] text-accent-soft">DEMONSTRATION</p>
          <p className="mt-2 text-sm font-medium text-ink">{gameById(gameId).name}</p>
          <dl className="mt-3 space-y-2 text-sm leading-6">
            <div>
              <dt className="text-muted">What happened</dt>
              <dd className="text-ink">{clip.whatHappened}</dd>
            </div>
            <div>
              <dt className="text-muted">Why it happened</dt>
              <dd className="text-ink">{clip.whyItHappened}</dd>
            </div>
            <div>
              <dt className="text-muted">What to practice</dt>
              <dd className="text-ink">{clip.whatToPractice}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {related ? (
              <button
                type="button"
                className={primaryButton}
                onClick={() => {
                  closeAnalysis()
                  openReport(related.id)
                }}
              >
                View sample report
              </button>
            ) : null}
            <button type="button" className={secondaryButton} onClick={closeAnalysis}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">Select a sample clip to preview the report shape.</p>
      )}
    </Modal>
  )
}
