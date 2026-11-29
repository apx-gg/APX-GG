import { Activity, ArrowRight, Check, Eye, Lightbulb } from 'lucide-react'
import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { clipById, gameById } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { card, focusRing } from '../styles/ui.ts'
import type { AnalysisRecord } from '../types/index.ts'
import { ClipPlaceholder } from './ClipPlaceholder.tsx'

type AnalysisTab = 'overview' | 'why' | 'practice'

const tabs: { id: AnalysisTab; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', icon: Eye },
  { id: 'why', label: 'Why it happened', icon: Activity },
  { id: 'practice', label: 'Practice', icon: Lightbulb },
]

export function FeaturedAnalysis({ analysis }: { analysis: AnalysisRecord }) {
  const { openReport } = useAppState()
  const [activeTab, setActiveTab] = useState<AnalysisTab>('overview')
  const game = gameById(analysis.gameId)
  const clip = clipById(analysis.clipId)
  const content = activeTab === 'overview'
    ? analysis.insight
    : activeTab === 'why'
      ? clip?.whyItHappened
      : clip?.whatToPractice

  return (
    <article className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-muted text-accent-soft"><Activity size={17} /></span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-ink">Most recent match analysis</h2>
            <p className="mt-0.5 text-[10px] font-medium tracking-[0.12em] text-muted">DEMONSTRATION REPORT</p>
          </div>
        </div>
        <button type="button" className={`inline-flex items-center gap-1.5 text-xs font-medium text-accent-soft hover:text-ink ${focusRing}`} onClick={() => openReport(analysis.id)}>
          View full analysis <ArrowRight size={14} />
        </button>
      </div>

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(220px,0.72fr)_minmax(0,1.28fr)]">
        <div className="space-y-3">
          {clip ? <ClipPlaceholder label={clip.title} game={game.shortName} /> : null}
          <div>
            <p className="text-sm font-semibold text-ink">{analysis.title}</p>
            <p className="mt-1 text-xs text-muted">{game.name} · {analysis.dateLabel} · {analysis.category}</p>
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label="Analysis sections">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs transition-colors sm:px-3',
                  focusRing,
                  activeTab === id ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink',
                )}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
          <div className="flex min-h-36 flex-col justify-center py-5" role="tabpanel">
            <p className="text-[10px] font-semibold tracking-[0.15em] text-accent-soft">{activeTab === 'overview' ? 'KEY INSIGHT' : activeTab === 'why' ? 'CAUSE' : 'NEXT REP'}</p>
            <p className="mt-2 text-sm leading-6 text-ink">{content ?? 'No sample detail is available for this section.'}</p>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line pt-3 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-accent-soft" /> One focused takeaway</span>
            <span>Sample content · not AI-generated</span>
          </div>
        </div>
      </div>
    </article>
  )
}
