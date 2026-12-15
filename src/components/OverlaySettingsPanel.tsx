import { captureAccelerator } from '../overlay/keyCapture.ts'
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from 'react'
import { Monitor, Move, ShieldCheck } from 'lucide-react'
import { desktopBridge, saveBrowserNotificationPolicy } from '../platform/desktop.ts'
import { DEFAULT_OVERLAY_SETTINGS, type OverlayDisplay, type OverlaySettings, type OverlaySettingsPatch, type OverlayShortcutId, type OverlayShortcutStatus } from '../overlay/types.ts'
import { interruptionSuppressed, overlayCategories, overlayCorners, recognizedGames, type OverlayCorner, type OverlayDelivery, type QueuedOverlayEvent } from '../overlay/events.ts'
import { card, field, secondaryButton } from '../styles/ui.ts'

const shortcutLabels: Record<OverlayShortcutId, string> = {
  toggleInteractive: 'Toggle interactive overlay',
  toggleHud: 'Show or hide the HUD',
  muteMicrophone: 'Toggle microphone mute',
  toggleDeafen: 'Toggle deafen',
  emergencyClose: 'Emergency hide',
  markHighlight: 'Mark highlight',
  toggleRecording: 'Start or stop Native recording',
  saveReplay: 'Save replay',
}
const preferenceLabels = {
  speaker: 'Active speakers', message: 'Direct messages', friend: 'Friend requests', community: 'Communities', team: 'Teams',
  call: 'Incoming calls', recording: 'Recording confirmations', highlight: 'Highlight confirmations', replay: 'Replay confirmations',
  export: 'Exports', sync: 'Clip synchronization', performance: 'Performance warnings', safety: 'Recording safety',
}
const demos = {
  speaker: '● Alex is speaking',
  speakers: '● Alex is speaking · ● Sam is speaking · +2 more',
  replay: 'Replay saved · Find it later in Studio.',
  highlight: 'Highlight marked. 01:25:44 · Find it later in Studio.',
  storage: 'Low recording storage · Free space or select a different drive.',
  failure: 'Recording failed · Open Studio Guard for details.',
  dnd: 'A direct message arrived. Critical recording warnings remain eligible.',
}

export function OverlaySettingsPanel({ section = 'overlay' }: { section?: 'overlay' | 'notifications' | 'keybinds' }) {
  const [capturing, setCapturing] = useState<OverlayShortcutId | null>(null)
  const [settings, setSettings] = useState<OverlaySettings>(DEFAULT_OVERLAY_SETTINGS)
  const [displays, setDisplays] = useState<OverlayDisplay[]>([])
  const [shortcuts, setShortcuts] = useState<OverlayShortcutStatus | null>(null)
  const [loading, setLoading] = useState(desktopBridge.isAvailable)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [demo, setDemo] = useState<keyof typeof demos>('speaker')
  const [editing, setEditing] = useState(false)
  const overlayPanel = useRef<HTMLElement>(null)
  const [demoAt, setDemoAt] = useState(() => Date.now())
  const [history, setHistory] = useState<QueuedOverlayEvent[]>([])

  useEffect(() => {
    if (section !== 'overlay' || !desktopBridge.isAvailable || !editing) return
    const workspace = overlayPanel.current?.closest('.apx-workspace-page')
    const stopWhenHidden = () => {
      if (document.hidden || (workspace instanceof HTMLElement && workspace.hidden)) setEditing(false)
    }
    const observer = new MutationObserver(stopWhenHidden)
    if (workspace) observer.observe(workspace, { attributes: true, attributeFilter: ['hidden'] })
    document.addEventListener('visibilitychange', stopWhenHidden)
    stopWhenHidden()
    return () => {
      desktopBridge.overlay.setLayoutPreview(null)
      observer.disconnect()
      document.removeEventListener('visibilitychange', stopWhenHidden)
    }
  }, [editing, section])

  useEffect(() => {
    if (section === 'overlay' && editing) desktopBridge.overlay.setLayoutPreview(demo)
  }, [demo, editing, section])

  useEffect(() => {
    if (!desktopBridge.isAvailable) {
      void desktopBridge.overlay.getSettings().then(setSettings)
      return
    }
    let active = true
    void Promise.all([desktopBridge.overlay.getSettings(), desktopBridge.overlay.getDisplays(), desktopBridge.overlay.getShortcutStatuses()]).then(([nextSettings, nextDisplays, nextShortcuts]) => {
      if (!active) return
      setSettings(nextSettings)
      setDisplays(nextDisplays)
      setShortcuts(nextShortcuts)
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load APX Overlay settings.')
    }).finally(() => { if (active) setLoading(false) })
    const unsubscribe = desktopBridge.overlay.onShortcutStatus((next) => { if (active) setShortcuts(next) })
    return () => { active = false; unsubscribe() }
  }, [])

  async function save(patch: OverlaySettingsPatch, message = 'Overlay settings saved on this device.') {
    if (!desktopBridge.isAvailable && patch.policy) {
      saveBrowserNotificationPolicy(patch.policy)
      setSettings((current) => ({ ...current, policy: patch.policy! }))
      setNotice(message)
      return
    }
    setSaving(true)
    setError(null)
    setNotice('')
    try {
      const result = await desktopBridge.overlay.updateSettings(patch)
      setSettings(result.settings)
      setShortcuts(result.shortcuts)
      setNotice(message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save APX Overlay settings.')
    } finally {
      setSaving(false)
    }
  }

  function updateShortcut(id: OverlayShortcutId, patch: Partial<OverlaySettings['shortcuts'][OverlayShortcutId]>) {
    const next = { ...settings.shortcuts[id], ...patch }
    void save({ shortcuts: { [id]: next } }, 'Shortcut settings saved. Registration status is shown below each shortcut.')
  }

  const receiveShortcut = useEffectEvent((accelerator: string) => {
    if (capturing === null) return
    setCapturing(null)
    updateShortcut(capturing, { accelerator, enabled: true })
  })
  useEffect(() => {
    if (capturing === null) return
    desktopBridge.overlay.captureShortcut(true)
    const unsubscribe = desktopBridge.overlay.onCapturedShortcut((accelerator) => receiveShortcut(accelerator))
    return () => { unsubscribe(); desktopBridge.overlay.captureShortcut(false) }
  }, [capturing])

  function updateRange(key: 'opacity' | 'scale' | 'positionX' | 'positionY', event: ChangeEvent<HTMLInputElement>) {
    const value = Number(event.currentTarget.value)
    setSettings((current) => ({ ...current, [key]: value }))
    if (editing) {
      if (key === 'positionX' || key === 'positionY') setDemo('speaker')
      desktopBridge.overlay.updateLayoutPreview({ [key]: value })
    }
  }

  async function saveRange(key: 'opacity' | 'scale' | 'positionX' | 'positionY') {
    await save({ [key]: settings[key] }, 'Layout settings saved.')
  }

  const browserMessage = !desktopBridge.isAvailable
  const updatePolicy = (patch: Partial<OverlaySettings['policy']>) => void save({ policy: { ...settings.policy, ...patch } })
  const interruptionControls = <div className="mt-4 space-y-3 rounded-lg border border-line bg-background p-3">
    <h3 className="text-sm font-medium">Notification interruptions</h3>
    <label data-settings-target="dnd" className="block text-xs text-muted">Do Not Disturb
      <select className={field} value={settings.policy.dnd === 'on' && settings.policy.until !== null ? 'temporary' : settings.policy.dnd}
        onChange={(event) => {
          const selected = event.currentTarget.value
          updatePolicy({ dnd: selected === 'gaming' ? 'gaming' : selected === 'off' ? 'off' : 'on',
            until: selected === 'temporary' ? Date.now() + 30 * 60_000 : null })
        }}>
        <option value="off">Off</option><option value="on">On</option><option value="temporary">Temporarily on</option>
        {!browserMessage && <option value="gaming">Automatic for recognized games</option>}
      </select>
    </label>
    {settings.policy.dnd === 'on' && settings.policy.until !== null && <div className="flex gap-2">
      {[15, 30, 60, 120].map((minutes) => <button key={minutes} type="button" className={secondaryButton}
        onClick={() => updatePolicy({ until: Date.now() + minutes * 60_000 })}>{minutes} min</button>)}
      <span className="text-xs text-muted">Until {new Date(settings.policy.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
    </div>}
    {!browserMessage && <>
      <SettingToggle title="Quiet social notifications while recording" description="Voice and recording safety warnings remain available." checked={settings.policy.whileRecording}
        disabled={saving} onChange={(whileRecording) => updatePolicy({ whileRecording })} />
      {settings.policy.dnd === 'gaming' && <details><summary className="text-xs text-muted">Games allowed to interrupt</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">{[...new Set(Object.values(recognizedGames))].map((game) => <label key={game} className="text-xs">
          <input type="checkbox" checked={settings.policy.gamingExceptions?.includes(game) ?? false} onChange={(event) => {
            const previous = settings.policy.gamingExceptions ?? []
            updatePolicy({ gamingExceptions: event.currentTarget.checked ? [...previous, game] : previous.filter((name) => name !== game) })
          }} /> {game}</label>)}</div>
      </details>}
    </>}
    <div className="grid gap-2 sm:grid-cols-2">{overlayCategories.filter((category) => !browserMessage || ['message', 'friend', 'community', 'team', 'call'].includes(category))
      .map((category) => <label key={category} data-settings-target={category === 'highlight' ? 'highlight-notice' : undefined}
        className="block text-xs text-muted">{preferenceLabels[category]}
        <select className={field} value={settings.policy.delivery[category] ?? ''} onChange={(event) => {
          const delivery = { ...settings.policy.delivery }
          if (event.currentTarget.value) delivery[category] = event.currentTarget.value as OverlayDelivery
          else delete delivery[category]
          updatePolicy({ delivery })
        }}>
          <option value="">Default</option>
          {!browserMessage && <option value="overlay">Overlay</option>}
          {!browserMessage && category !== 'speaker' && <option value="desktop">Desktop notification</option>}
          <option value="history">{category === 'speaker' ? 'Hidden' : 'History only'}</option>
        </select>
      </label>)}</div>
  </div>
  if (loading && section !== 'overlay') return <p role="status">Loading device preferences…</p>
  if (section === "notifications") return <>{interruptionControls}{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}</>
  if (section === "keybinds") return browserMessage ? <p>Global keybinds require APX Desktop.</p> : <>
          <div className="space-y-3 rounded-lg border border-line bg-background p-4">
            <div className="flex items-center gap-2"><ShieldCheck size={14} className="text-accent-soft"/><h3 className="text-sm font-medium text-ink">Global shortcuts</h3></div>
            <p className="text-[11px] leading-5 text-muted">Select a binding, then press the desired combination. A rejected change keeps the previous binding.</p>
            <p className="text-[11px] text-muted">To start recording by shortcut, select a Native source and default recording folder in Studio first.</p>
            <button type="button" disabled={saving} onClick={() => { if (window.confirm("Restore all default shortcuts?")) void save({ shortcuts: DEFAULT_OVERLAY_SETTINGS.shortcuts }) }}>Reset all</button>
            <div className="space-y-2">{(Object.keys(shortcutLabels) as OverlayShortcutId[]).map((id) => {
              const status = shortcuts?.[id]
              return <div data-settings-target={id === 'markHighlight' ? 'highlight-key' : id === 'saveReplay' ? 'replay-key' : undefined}
                className="grid items-center gap-2 rounded-md border border-line/70 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(110px,155px)_auto]" key={id}>
                <span className="min-w-0 text-xs text-ink">{shortcutLabels[id]}</span>
                <button type="button" className={field} disabled={saving} aria-label={`Bind ${shortcutLabels[id]}`} aria-pressed={capturing === id}
                  onClick={() => setCapturing(id)} onBlur={() => setCapturing(null)} onKeyDown={(event) => {
                    if (capturing !== id) return
                    if (event.key === 'Tab') { setCapturing(null); return }
                    event.preventDefault()
                    event.stopPropagation()
                    if (event.key === 'Escape' && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) { setCapturing(null); return }
                    const accelerator = captureAccelerator(event)
                    if (accelerator) { setCapturing(null); updateShortcut(id, { accelerator, enabled: true }) }
                  }}>{capturing === id ? 'Press a shortcut (Esc cancels)' : settings.shortcuts[id].accelerator || 'Unassigned'}</button>
                <div className="flex gap-2"><button type="button" disabled={saving} onClick={() => updateShortcut(id, { accelerator: '', enabled: false })}>Clear</button>
                  <button type="button" disabled={saving} onClick={() => updateShortcut(id, DEFAULT_OVERLAY_SETTINGS.shortcuts[id])}>Reset</button></div>
                <label className="flex items-center gap-1.5 text-[10px] text-muted"><input type="checkbox" checked={settings.shortcuts[id].enabled} disabled={saving} onChange={(event) => updateShortcut(id, { enabled: event.currentTarget.checked })} />Enabled</label>
                <p className={`text-[10px] sm:col-span-3 ${status?.registered ? 'text-emerald-200' : settings.shortcuts[id].enabled ? 'text-amber-200' : 'text-muted'}`}>{status?.registered ? `${status.accelerator} is active` : settings.shortcuts[id].enabled ? `${settings.shortcuts[id].accelerator || 'No shortcut'} is unavailable. Close any duplicate APX instance or choose a different shortcut here.` : 'Disabled'}</p>
              </div>
            })}</div>
          </div>
    {error && <p role="alert" className="text-rose-300">{error}</p>}{notice && <p role="status">{notice}</p>}
  </>
  return <section ref={overlayPanel} className={`${card} mb-4 p-5 sm:p-6`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent-soft">Desktop companion</p><h2 className="mt-1 text-base font-semibold">APX Overlay</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted">A light voice HUD that can sit above windowed and borderless games. It never joins a second voice room.</p></div>
      {browserMessage ? <span className="rounded-full border border-line px-2.5 py-1 text-[10px] text-muted">APX Desktop only</span> : <span className={`rounded-full border px-2.5 py-1 text-[10px] ${settings.enabled ? 'border-emerald-400/20 bg-emerald-400/[.06] text-emerald-200' : 'border-line text-muted'}`}>{settings.enabled ? 'Enabled' : 'Off'}</span>}
    </div>

    {browserMessage ? <p>The gaming overlay requires APX Desktop.</p>
      : loading ? <p role="status" className="mt-4 text-sm text-muted">Loading overlay settings…</p>
      : <div className="mt-5 space-y-5">
        <label className="flex items-start gap-3 rounded-lg border border-line bg-background p-3 text-sm"><input type="checkbox" checked={settings.enabled} disabled={saving} onChange={(event) => void save({ enabled: event.currentTarget.checked }, event.currentTarget.checked ? 'APX Overlay enabled.' : 'APX Overlay disabled.')} className="mt-1 accent-accent"/><span className="font-medium text-ink">Enable APX Overlay<span className="mt-1 block text-xs font-normal leading-5 text-muted">Off by default. When enabled, the passive HUD passes mouse input through to your game.</span></span></label>

        <div className="flex flex-wrap items-center gap-3" data-settings-target="overlay-layout">
          <button type="button" className={secondaryButton} aria-pressed={editing} onClick={() => setEditing(!editing)}>
            {editing ? 'Finish editing layout' : 'Edit layout'}
          </button>
          {editing && <p role="status" className="text-xs text-muted">Live preview on the selected display. Your mouse passes through it.</p>}
        </div>
        {settings.enabled || editing ? <>
          <div className="grid gap-3 md:grid-cols-2">
            <SettingToggle title="Voice HUD" description="Show participants from the active APX direct or group voice call." checked={settings.voiceHudEnabled} disabled={saving} onChange={(checked) => void save({ voiceHudEnabled: checked })}/>
            <SettingToggle title="Allow interactive mode" description="Enable the global shortcut and overlay controls. Shift + Escape always hides it." checked={settings.interactiveEnabled} disabled={saving} onChange={(checked) => void save({ interactiveEnabled: checked })}/>
            <SettingToggle title="Streamer privacy" description="Hide voice channel and participant identities in the overlay." checked={settings.streamerMode} disabled={saving} onChange={(checked) => void save({ streamerMode: checked })}/>
            <SettingToggle title="Reduced motion" description="Use static speaking states and remove overlay transitions." checked={settings.reducedMotion} disabled={saving} onChange={(checked) => void save({ reducedMotion: checked })}/>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <SettingToggle title="Show avatars" description="Show a small profile image next to each speaker." checked={settings.avatars} disabled={saving} onChange={(avatars) => void save({ avatars })} />
            <SettingToggle title="Show speaker names" description="Show the display name beside each indicator." checked={settings.usernames} disabled={saving} onChange={(usernames) => void save({ usernames })} />
            <label className="text-xs text-muted">Maximum visible speakers<select className={field} value={settings.maxSpeakers}
              onChange={(event) => void save({ maxSpeakers: Number(event.currentTarget.value) })}>{[1, 2, 3, 4, 5, 6].map((limit) => <option key={limit}>{limit}</option>)}</select></label>
            <label className="text-xs text-muted">Notification duration<select className={field} value={settings.durationMs}
              onChange={(event) => void save({ durationMs: Number(event.currentTarget.value) })}>{[2000, 2500, 3000, 3500, 4000].map((ms) => <option key={ms} value={ms}>{ms / 1000}s</option>)}</select></label>
          </div>
          <SettingToggle title="Highlight confirmation sound" description="System audio capture may include this sound." checked={settings.highlightSound}
            disabled={saving} onChange={(highlightSound) => void save({ highlightSound })} />
          <SettingToggle title="Include speaker indicators in Compatibility recordings" description="Adds speaking indicators to the video. Notification cards and warnings stay out of this layer." checked={settings.includeVoiceInRecordings}
            disabled={saving} onChange={(includeVoiceInRecordings) => void save({ includeVoiceInRecordings })} />

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-2 text-xs text-muted">Voice display
              <select className={field} value={settings.voiceHudMode} disabled={saving || !settings.voiceHudEnabled} onChange={(event) => void save({ voiceHudMode: event.currentTarget.value as OverlaySettings['voiceHudMode'] })}>
                <option value="compact">Compact · speaking players</option><option value="standard">Standard · all participants</option><option value="minimal">Minimal · count only</option><option value="hidden">Hidden</option>
              </select>
            </label>
            <label className="block space-y-2 text-xs text-muted"><span className="flex items-center gap-1"><Monitor size={13}/> Preferred monitor</span>
              <select className={field} value={settings.monitorId} disabled={saving || !displays.length} onChange={(event) => void save({ monitorId: event.currentTarget.value })}>
                <option value="primary">Primary display</option>{displays.filter((display) => !display.primary).map((display) => <option value={display.id} key={display.id}>{display.label} · {display.width} × {display.height}</option>)}
              </select>
            </label>
          </div>

          <div className="space-y-4 rounded-lg border border-line bg-background p-4">
            <div className="flex items-center gap-2"><Move size={14} className="text-accent-soft"/><h3 className="text-sm font-medium text-ink">Layout and display</h3></div>
            <Range label="HUD opacity" value={settings.opacity} min={0.45} max={1} step={0.05} format={(value) => `${Math.round(value * 100)}%`} disabled={saving} onChange={(event) => updateRange('opacity', event)} onCommit={() => void saveRange('opacity')}/>
            <Range label="HUD scale" value={settings.scale} min={0.75} max={1.35} step={0.05} format={(value) => `${Math.round(value * 100)}%`} disabled={saving} onChange={(event) => updateRange('scale', event)} onCommit={() => void saveRange('scale')}/>
            <Range label="Horizontal position" value={settings.positionX} min={0} max={1} step={0.01} format={(value) => `${Math.round(value * 100)}%`} disabled={saving} onChange={(event) => updateRange('positionX', event)} onCommit={() => void saveRange('positionX')}/>
            <Range label="Vertical position" value={settings.positionY} min={0} max={1} step={0.01} format={(value) => `${Math.round(value * 100)}%`} disabled={saving} onChange={(event) => updateRange('positionY', event)} onCommit={() => void saveRange('positionY')}/>
            <div className="flex flex-wrap gap-2">{[{ label: 'Top left', x: 0, y: 0 }, { label: 'Top right', x: 1, y: 0 },
              { label: 'Bottom left', x: 0, y: 1 }, { label: 'Bottom right', x: 1, y: 1 }].map(({ label, x, y }) => <button type="button"
                key={label} className={secondaryButton} disabled={saving} onClick={() => {
                  setDemo('speaker')
                  void save({ positionX: x, positionY: y })
                }}>{label}</button>)}</div>
            <div className="grid gap-2 sm:grid-cols-2">{(['notificationCorner', 'warningCorner'] as const).map((setting) =>
              <label key={setting} className="text-xs text-muted">{setting === 'warningCorner' ? 'Warning position' : 'Notification position'}
                <select className={field} value={settings[setting] ?? ''} onChange={(event) => {
                  setDemo(setting === 'warningCorner' ? 'storage' : 'highlight')
                  void save({ [setting]: (event.currentTarget.value || null) as OverlayCorner | null })
                }}>
                  <option value="">Follow speaker position</option>
                  {overlayCorners.map((corner) => <option key={corner} value={corner}>{corner.replace('-', ' ')}</option>)}
                </select>
              </label>)}</div>
            <p className="text-xs text-muted">If several events overlap, the highest-priority notification positions the combined panel.</p>
            <div className="flex flex-wrap gap-2"><button type="button" disabled={saving} className={`${secondaryButton} py-1.5 text-xs`} onClick={() => {
              setDemo('speaker')
              void save({ positionX: 1, positionY: 0, scale: 1, opacity: 0.9, monitorId: 'primary' }, 'Default layout restored.')
            }}>Reset layout</button></div>
          </div>

        </> : null}
        <div className="space-y-2 rounded-lg border border-line bg-background p-4">
          <h3 className="text-sm font-medium">Overlay preview</h3>
          <select aria-label="Demonstration event" className={field} value={demo} onChange={(event) => {
            setDemo(event.currentTarget.value as keyof typeof demos)
            setDemoAt(Date.now())
          }}>
            <option value="speaker">One speaker</option><option value="speakers">Multiple speakers</option><option value="replay">Saved replay</option>
            <option value="highlight">Marked highlight</option><option value="storage">Low storage</option><option value="failure">Critical failure</option><option value="dnd">Do Not Disturb</option>
          </select>
          <p role="status" className="rounded-md bg-black/70 p-3 text-xs text-ink">
            Demonstration · {demo === 'dnd' && interruptionSuppressed(settings.policy, 'message', { now: demoAt, gaming: true, recording: true })
              ? 'Direct message held in notification history.' : demos[demo]}
          </p>
        </div>
        <details className="rounded-lg border border-line bg-background p-4" onToggle={(event) => {
          if (event.currentTarget.open) void desktopBridge.overlay.getHistory().then(setHistory).catch(() => setHistory([]))
        }}>
          <summary className="cursor-pointer text-sm">Recording and overlay history</summary>
          <ul className="mt-2 space-y-2 text-xs text-muted">{history.map((event) => <li key={`${event.key}:${event.at}`}>
            <strong className="text-ink">{event.title}</strong> {event.detail}
          </li>)}</ul>
          {history.length === 0 && <p className="mt-2 text-xs text-muted">No activity this session.</p>}
        </details>
        {error ? <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-400/[.06] px-3 py-2 text-xs text-rose-200">{error}</p> : null}
        {notice ? <p role="status" className="text-xs text-emerald-200">{notice}</p> : null}
      </div>}
  </section>
}

function SettingToggle({ title, description, checked, disabled, onChange }: { title: string; description: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex items-start gap-3 rounded-lg border border-line bg-background p-3 text-sm"><input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} className="mt-1 accent-accent"/><span className="font-medium text-ink">{title}<span className="mt-1 block text-xs font-normal leading-5 text-muted">{description}</span></span></label>
}

function Range({ label, value, min, max, step, format, disabled, onChange, onCommit }: { label: string; value: number; min: number; max: number; step: number; format: (value: number) => string; disabled: boolean; onChange: (event: ChangeEvent<HTMLInputElement>) => void; onCommit: () => void }) {
  return <label className="block text-xs text-muted"><span className="mb-1 flex justify-between gap-2"><span>{label}</span><span className="tabular-nums text-ink">{format(value)}</span></span><input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={onChange} onPointerUp={onCommit} onKeyUp={onCommit} onBlur={onCommit} className="w-full accent-accent disabled:opacity-50"/></label>
}
