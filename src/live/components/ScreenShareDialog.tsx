import { AppWindow, ArrowUpRight, Monitor, ShieldAlert, X } from 'lucide-react'
import { focusRing, primaryButton } from '../../styles/ui.ts'
import { SCREEN_SHARE_QUALITY_PRESETS, type ScreenCaptureSource, type ScreenShareQualityId, type ScreenShareStatus, type ScreenSourcePickerRequest } from '../types/screenShare.ts'

export function ScreenShareDialog({
  open,
  desktop,
  status,
  quality,
  audienceName,
  audienceCount,
  sourceRequest,
  selectedSourceId,
  onQualityChange,
  onSelectSource,
  onConfirmSource,
  onStart,
  onCancel,
}: {
  open: boolean
  desktop: boolean
  status: ScreenShareStatus
  quality: ScreenShareQualityId
  audienceName: string
  audienceCount: number
  sourceRequest: ScreenSourcePickerRequest | null
  selectedSourceId: string | null
  onQualityChange: (quality: ScreenShareQualityId) => void
  onSelectSource: (sourceId: string) => void
  onConfirmSource: () => void
  onStart: () => void
  onCancel: () => void
}) {
  if (!open) return null
  const waitingForSource = status === 'requesting_permission' || status === 'selecting_source' || status === 'starting'
  const sources = sourceRequest?.sources ?? []
  const applications = sources.filter((source) => source.kind === 'application')
  const displays = sources.filter((source) => source.kind === 'display')
  const canCancelPending = Boolean(sourceRequest)

  return <div className="fixed inset-0 z-[110] grid place-items-center bg-black/75 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !waitingForSource) onCancel() }}>
    <section role="dialog" aria-modal="true" aria-labelledby="apx-live-title" className="apx-modal-enter max-h-[min(90vh,760px)] w-full max-w-2xl overflow-y-auto rounded-xl border border-line bg-card shadow-2xl">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-card px-4 py-3 sm:px-5">
        <div><p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-accent-soft">APX Live</p><h2 id="apx-live-title" className="mt-1 text-sm font-semibold text-ink">Share your screen</h2><p className="mt-1 text-[10px] text-muted">Your current voice call stays connected. Screen sharing sends video only.</p></div>
        <button type="button" aria-label="Close screen sharing" disabled={waitingForSource && !canCancelPending} onClick={onCancel} className={`rounded-md p-1.5 text-muted hover:bg-white/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35 ${focusRing}`}><X size={15}/></button>
      </header>

      <div className="space-y-4 p-4 sm:p-5">
        {sourceRequest ? <section aria-label="Choose a screen source" className="space-y-4">
          <p className="rounded-lg border border-line bg-background px-3 py-2 text-[10px] leading-4 text-muted">Sharing is sent only to <span className="font-medium text-ink">{audienceName}</span> · {audienceCount} {audienceCount === 1 ? 'person is' : 'people are'} currently in this voice call.</p>
          <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.05] p-3 text-[10px] leading-4 text-amber-100"><ShieldAlert size={14} className="mr-1.5 inline-block align-[-2px]"/>Choose only the window or display you intend to share. Entire-display sharing can reveal private messages, notifications, passwords, and other applications.</div>
          {applications.length ? <SourceGroup title="Applications" sources={applications} selectedSourceId={selectedSourceId} onSelectSource={onSelectSource}/> : null}
          {displays.length ? <SourceGroup title="Entire displays" sources={displays} selectedSourceId={selectedSourceId} onSelectSource={onSelectSource}/> : null}
          {!sources.length ? <p role="status" className="rounded-lg border border-line bg-background p-4 text-xs text-muted">No shareable sources were found. Check your operating system’s screen recording permission, then try again.</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onCancel} className={`rounded-md border border-line px-3 py-2 text-[10px] text-muted hover:bg-white/5 ${focusRing}`}>Cancel</button>
            <button type="button" disabled={!selectedSourceId} onClick={onConfirmSource} className={`${primaryButton} px-3 py-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-45`}>Share selected source <ArrowUpRight size={13}/></button>
          </div>
        </section> : <>
          <div className="grid gap-2 sm:grid-cols-2">
            {SCREEN_SHARE_QUALITY_PRESETS.map((preset) => <button key={preset.id} type="button" disabled={waitingForSource} aria-pressed={quality === preset.id} onClick={() => onQualityChange(preset.id)} className={`rounded-lg border p-3 text-left transition-colors disabled:opacity-45 ${quality === preset.id ? 'border-accent/65 bg-accent/[0.09]' : 'border-line bg-background hover:border-white/15'} ${focusRing}`}>
              <span className="block text-xs font-semibold text-ink">{preset.label}</span><span className="mt-1 block text-[10px] text-muted">{preset.target} · up to {(preset.maxBitrate / 1_000_000).toFixed(1)} Mbps cap</span>
            </button>)}
          </div>
          <p className="text-[9px] leading-4 text-muted">These are requested capture targets. Actual resolution and frame rate depend on the source, device, browser, and network. APX won’t upscale a smaller source.</p>
          <p className="text-[9px] leading-4 text-muted">The bitrate is a requested encoding cap, not a live bandwidth measurement. Actual upload may be lower.</p>
          <p className="rounded-lg border border-line bg-background px-3 py-2 text-[10px] leading-4 text-muted">The stream will be visible only to <span className="font-medium text-ink">{audienceName}</span> · {audienceCount} {audienceCount === 1 ? 'person is' : 'people are'} currently in this voice call.</p>
          <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.05] p-3 text-[10px] leading-4 text-amber-100"><ShieldAlert size={14} className="mr-1.5 inline-block align-[-2px]"/>Application-window sharing is usually safer than sharing your whole display. APX does not capture your microphone as part of screen sharing.</div>
          {waitingForSource ? <p role="status" className="rounded-lg border border-line bg-background p-3 text-[10px] leading-4 text-muted">{desktop ? 'Opening APX’s screen source picker…' : 'Waiting for your browser’s screen source picker. Cancel the request in the browser dialog to return.'}</p> : desktop ? <p className="rounded-lg border border-line bg-background p-3 text-[10px] leading-4 text-muted">APX Desktop will show a source picker with application and display previews. Screen audio is not available in this phase.</p> : <p className="rounded-lg border border-line bg-background p-3 text-[10px] leading-4 text-muted">Your browser will show its own source and permission picker. APX can share only sources your browser allows.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={waitingForSource} onClick={onCancel} className={`rounded-md border border-line px-3 py-2 text-[10px] text-muted hover:bg-white/5 disabled:opacity-35 ${focusRing}`}>Cancel</button>
            <button type="button" disabled={waitingForSource} onClick={onStart} className={`${primaryButton} px-3 py-2 text-[10px] disabled:opacity-50`}><Monitor size={13}/>{waitingForSource ? statusLabel(status) : 'Choose source & share'}</button>
          </div>
        </>}
      </div>
    </section>
  </div>
}

function SourceGroup({ title, sources, selectedSourceId, onSelectSource }: { title: string; sources: ScreenCaptureSource[]; selectedSourceId: string | null; onSelectSource: (sourceId: string) => void }) {
  return <div className="space-y-2"><h3 className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">{title}</h3><div className="grid gap-2 sm:grid-cols-2">{sources.map((source) => <button key={source.id} type="button" aria-pressed={selectedSourceId === source.id} onClick={() => onSelectSource(source.id)} className={`overflow-hidden rounded-lg border text-left transition-colors ${selectedSourceId === source.id ? 'border-accent/70 bg-accent/[0.08]' : 'border-line bg-background hover:border-white/20'} ${focusRing}`}>
    <div className="relative aspect-video bg-black">{source.thumbnailDataUrl ? <img src={source.thumbnailDataUrl} alt="" className="h-full w-full object-cover" loading="lazy"/> : <div className="grid h-full place-items-center text-muted">{source.kind === 'display' ? <Monitor size={22}/> : <AppWindow size={22}/>}</div>}{source.appIconDataUrl ? <img src={source.appIconDataUrl} alt="" className="absolute bottom-2 left-2 h-6 w-6 rounded-md border border-white/20 bg-black/70 p-0.5"/> : null}</div>
    <div className="flex items-center justify-between gap-2 p-2.5"><span className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium text-ink"><span className="shrink-0">{source.kind === 'display' ? <Monitor size={12}/> : <AppWindow size={12}/>}</span><span className="truncate">{source.title}</span></span><span className="shrink-0 text-[9px] text-muted">{source.resolution ?? (source.kind === 'display' ? 'Display' : 'Window')}</span></div>
  </button>)}</div></div>
}

function statusLabel(status: ScreenShareStatus) {
  if (status === 'selecting_source') return 'Choose a source…'
  if (status === 'requesting_permission') return 'Waiting for permission…'
  return 'Starting…'
}
