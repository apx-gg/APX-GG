import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, RefreshCw, X } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import type { UpdateStatus } from '../updates/types.ts'
import { primaryButton, secondaryButton } from '../styles/ui.ts'
import { flushEditorBeforeUpdate } from '../updates/editorFlush.ts'

function useUpdateStatus() {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    let live = true
    void desktopBridge.updates.getStatus().then((value) => { if (live) setStatus(value) }).catch(() => undefined)
    const unsubscribe = desktopBridge.updates.onStatus((value) => { if (live) setStatus(value) })
    return () => { live = false; unsubscribe() }
  }, [])
  return status
}

function prettyBytes(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return null
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function UpdateCenter({ onVisibilityChange }: { onVisibilityChange?: (visible: boolean) => void }) {
  const status = useUpdateStatus()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const dialogRef = useRef<HTMLElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const ready = status?.phase === 'ready'
  const downloading = status?.phase === 'downloading' || status?.phase === 'verifying'

  const showProgress = downloading && Boolean(status?.preferences.notifications)
  useEffect(() => { onVisibilityChange?.(Boolean(ready || showProgress)) }, [ready, showProgress, onVisibilityChange])

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const trigger = triggerRef.current
    const dialog = dialogRef.current
    const focusable = () => [...(dialog?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])]
    focusable()[0]?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); return }
      if (event.key !== 'Tab') return
      const nodes = focusable()
      if (!nodes.length) return
      const first = nodes[0]
      const last = nodes.at(-1)!
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
      else trigger?.focus()
    }
  }, [open])

  async function install() {
    if (!status || busy) return
    setBusy(true); setMessage('')
    try {
      await flushEditorBeforeUpdate()
      const result = await desktopBridge.updates.install()
      if (!result.installed) {
        setMessage(`Finish these first, then restart APX: ${result.workloads.join(', ')}.`)
      } else setMessage('APX is preparing to restart and install the update.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The update could not be installed.') }
    finally { setBusy(false) }
  }

  if (!status?.supported) return null

  return <>
    {ready ? <button ref={triggerRef} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`${primaryButton} shrink-0 border border-rose-400/40 bg-rose-600 text-white hover:bg-rose-500`}>
      <RefreshCw size={14} aria-hidden="true" /> Restart to update
    </button> : downloading && status.preferences.notifications ? <button ref={triggerRef} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`${secondaryButton} shrink-0 text-[11px]`} aria-label="Show update download progress">
      <Download size={13} aria-hidden="true" /> Updating {status.percent == null ? '' : `${Math.floor(status.percent)}%`}
    </button> : null}

    {open ? <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false) }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="apx-update-title" className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#121214] p-5 shadow-2xl">
        <header className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-rose-400/20 bg-rose-500/10 text-rose-300"><RefreshCw size={18} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1"><h2 id="apx-update-title" className="text-base font-semibold">APX update</h2><p className="mt-1 text-xs text-muted">Stable release · {status.currentVersion} → {status.latestVersion ?? 'new version'}</p></div>
          <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink" aria-label="Close update dialog" onClick={() => setOpen(false)}><X size={16} /></button>
        </header>
        {downloading ? <div className="mt-5"><div className="flex justify-between text-xs"><span>Downloading update</span><span>{status.percent == null ? 'Progress unavailable' : `${Math.floor(status.percent)}%`}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-rose-500 transition-[width]" style={{ width: `${status.percent ?? 0}%` }} /></div><p className="mt-2 text-[11px] text-muted">{prettyBytes(status.transferredBytes) ?? '—'} of {prettyBytes(status.totalBytes) ?? '—'}</p></div> : null}
        <div className="mt-5 rounded-xl border border-white/10 bg-white/[.025] p-3">
          <h3 className="text-xs font-semibold">What’s new</h3><div className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-muted">{status.releaseNotes || 'Release notes will be available with this update.'}</div>
        </div>
        <div className="mt-4 rounded-xl border border-white/10 p-3 text-xs leading-5 text-muted"><p className="font-medium text-ink">Restart required to finish installing.</p>
          <p>APX never restarts automatically. It saves the open Editor project before continuing.</p>
          {status.workloads.length ? <p className="mt-2 flex gap-2 text-amber-200"><AlertTriangle size={14} className="mt-0.5 shrink-0" />Active: {status.workloads.join(', ')}. Finish or stop these safely before installing.</p> : <p className="mt-2 flex gap-2 text-emerald-300"><CheckCircle2 size={14} className="mt-0.5 shrink-0" />No active recording, replay capture, voice call, or export detected.</p>}
          {status.gameActive ? <p className="mt-2 flex gap-2 text-amber-200"><AlertTriangle size={14} className="mt-0.5 shrink-0" />APX detects a game session. Restarting APX is manual and may interrupt APX services; the game itself will remain open.</p> : null}
        </div>
        {message ? <p role="status" className="mt-3 text-xs text-amber-200">{message}</p> : null}
        <footer className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" className={secondaryButton} onClick={() => setOpen(false)}>Remind me later</button>
          <button type="button" className={`${primaryButton} border border-rose-400/40 bg-rose-600 text-white hover:bg-rose-500`} disabled={!ready || busy || status.workloads.length > 0} onClick={() => void install()}>{busy ? 'Preparing…' : 'Restart and install'}</button>
        </footer>
      </section>
    </div> : null}
  </>
}

export function UpdateSettings() {
  const status = useUpdateStatus()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function act(action: () => Promise<UpdateStatus>) {
    setBusy(true); setMessage('')
    try { const next = await action(); setMessage(next.error ?? (next.phase === 'up-to-date' ? 'APX is up to date.' : next.phase === 'available' ? `Version ${next.latestVersion} is available.` : 'Update status refreshed.')) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not check updates.') }
    finally { setBusy(false) }
  }
  async function change(key: 'autoDownload' | 'deferDownloadsDuringGaming' | 'notifications', value: boolean) {
    if (!status) return
    setBusy(true); setMessage('')
    try { await desktopBridge.updates.setPreferences({ ...status.preferences, [key]: value }) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Update preference could not be saved.') }
    finally { setBusy(false) }
  }

  if (!desktopBridge.isAvailable) return <div className="apx-settings-panel"><p>Automatic updates are available in the signed Windows desktop app.</p></div>
  if (!status) return <div className="apx-settings-panel" role="status">Loading update status…</div>
  return <div className="apx-settings-panel space-y-4">
    <div><h2>APX Desktop updates</h2><p className="mt-1 text-xs text-muted">Signed Windows x64 installer · Stable channel</p></div>
    <div className="flex flex-wrap items-center gap-3"><span className="rounded-lg border border-line bg-background/70 px-3 py-2 text-xs">Installed v{status.currentVersion}</span><span className="text-xs text-muted">{status.latestVersion ? `Latest v${status.latestVersion}` : status.phase === 'unsupported' ? 'Automatic updates unavailable in this build' : 'Latest version not checked yet'}</span></div>
    {status.phase === 'downloading' && <div><div className="flex justify-between text-xs"><span>Download progress</span><span>{status.percent == null ? 'Unavailable' : `${Math.floor(status.percent)}%`}</span></div><div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-rose-500" style={{ width: `${status.percent ?? 0}%` }} /></div></div>}
    {status.error ? <p role="alert" className="text-xs text-rose-300">{status.error}</p> : null}
    <div className="grid gap-2 text-xs">
      <label className="flex items-start gap-3"><input type="checkbox" checked={status.preferences.autoDownload} disabled={busy} onChange={(event) => void change('autoDownload', event.target.checked)} /><span>Download updates automatically<small className="mt-1 block text-muted">APX checks for stable releases and downloads them when available.</small></span></label>
      <label className="flex items-start gap-3"><input type="checkbox" checked={status.preferences.deferDownloadsDuringGaming} disabled={busy} onChange={(event) => void change('deferDownloadsDuringGaming', event.target.checked)} /><span>Defer downloads while a game is active<small className="mt-1 block text-muted">Uses APX’s current foreground-game signal; it may not detect every game.</small></span></label>
      <label className="flex items-start gap-3"><input type="checkbox" checked={status.preferences.notifications} disabled={busy} onChange={(event) => void change('notifications', event.target.checked)} /><span>Show update status in APX<small className="mt-1 block text-muted">The Restart to update button appears only after the signed update is downloaded and verified.</small></span></label>
    </div>
    {status.phase === 'available' ? <p className="text-xs text-muted">Version {status.latestVersion} is available. {status.preferences.autoDownload ? 'It will download automatically.' : 'Use Download update when you’re ready.'}</p> : null}
    {status.phase === 'waiting-for-workloads' ? <p className="text-xs text-muted">Download is waiting until APX no longer detects an active game session.</p> : null}
    {status.phase === 'failed' ? <button type="button" className={secondaryButton} disabled={busy} onClick={() => void act(desktopBridge.updates.check)}>Retry update check</button> : null}
    <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy || status.phase === 'unsupported'} onClick={() => void act(desktopBridge.updates.check)}>{busy ? 'Checking…' : 'Check for updates'}</button>
      {status.phase === 'available' && !status.preferences.autoDownload ? <button type="button" className={secondaryButton} disabled={busy} onClick={() => void act(desktopBridge.updates.download)}>{busy ? 'Starting…' : 'Download update'}</button> : null}</div>
    {message ? <p role="status" className="text-xs text-muted">{message}</p> : null}
    {status.releaseNotes ? <details><summary className="cursor-pointer text-xs text-muted">Release notes</summary><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">{status.releaseNotes}</p></details> : null}
    <p className="border-t border-line pt-3 text-[10px] leading-4 text-muted">Updates are restricted to signed, stable Windows x64 builds. Development and unsigned builds cannot use this feed. APX does not restart while Studio recording, replay capture, voice, or exports are active.</p>
  </div>
}
