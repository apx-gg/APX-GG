import { analysisById, clipById, gameById } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { secondaryButton } from '../styles/ui.ts'
import { Modal } from './Modal.tsx'

export function ReportModal() {
  const { reportId, closeReport } = useAppState()
  if (!reportId) return null
  const analysis = analysisById(reportId)
  if (!analysis) return null
  const game = gameById(analysis.gameId)
  const clip = clipById(analysis.clipId)

  return (
    <Modal title="Sample report" onClose={closeReport}>
      <p className="text-[11px] font-medium tracking-[0.14em] text-accent-soft">DEMONSTRATION</p>
      <h3 className="mt-2 text-base font-medium text-ink">{analysis.title}</h3>
      <p className="mt-1 text-xs text-muted">
        {game.name} · {analysis.dateLabel} · {analysis.category}
      </p>
      <p className="mt-4 text-sm leading-6 text-ink">{analysis.insight}</p>
      {clip ? (
        <dl className="mt-4 space-y-3 text-sm leading-6">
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
      ) : null}
      <p className="mt-4 text-xs leading-5 text-muted">
        This report was written by hand for the preview. No model reviewed a clip.
      </p>
      <button type="button" className={`${secondaryButton} mt-4`} onClick={closeReport}>
        Close
      </button>
    </Modal>
  )
}
