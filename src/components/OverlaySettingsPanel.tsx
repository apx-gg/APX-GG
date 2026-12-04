import { useEffect, useState, type ChangeEvent } from 'react'
import { Monitor, Move, ShieldCheck } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { DEFAULT_OVERLAY_SETTINGS, type OverlayDisplay, type OverlaySettings, type OverlaySettingsPatch, type OverlayShortcutId, type OverlayShortcutStatus } from '../overlay/types.ts'
import { card, field, secondaryButton } from '../styles/ui.ts'

const shortcutLabels: Record<OverlayShortcutId, string> = {
  toggleInteractive: 'Toggle interactive overlay',
  toggleHud: 'Show or hide the HUD',
  muteMicrophone: 'Toggle microphone mute',
  toggleDeafen: 'Toggle deafen',
  emergencyClose: 'Emergency hide',
}

export function OverlaySettingsPanel() {
  const [settings, setSettings] = useState<OverlaySettings>(DEFAULT_OVERLAY_SETTINGS)
  const [displays, setDisplays] = useState<OverlayDisplay[]>([])
  const [shortcuts, setShortcuts] = useState<OverlayShortcutStatus | null>(null)
  const [loading, setLoading] = useState(desktopBridge.isAvailable)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!desktopBridge.isAvailable) return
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
    setSettings((current) => ({ ...current, shortcuts: { ...current.shortcuts, [id]: next } }))
    void save({ shortcuts: { [id]: next } }, 'Shortcut settings saved. Registration status is shown below each shortcut.')
  }

  function updateRange(key: 'opacity' | 'scale' | 'positionX' | 'positionY', event: ChangeEvent<HTMLInputElement>) {
    const value = Number(event.currentTarget.value)
    setSettings((current) => ({ ...current, [key]: value }))
  }

  async function saveRange(key: 'opacity' | 'scale' | 'positionX' | 'positionY') {
    await save({ [key]: settings[key] }, 'Layout settings saved.')
  }

  const browserMessage = !desktopBridge.isAvailable
  return <section className={`${card} mb-4 p-5 sm:p-6`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent-soft">Desktop companion</p><h2 className="mt-1 text-base font-semibold">APX Overlay</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted">A light voice HUD that can sit above windowed and borderless games. It never joins a second voice room.</p></div>
      {browserMessage ? <span className="rounded-full border border-line px-2.5 py-1 text-[10px] text-muted">APX Desktop only</span> : <span className={`rounded-full border px-2.5 py-1 text-[10px] ${settings.enabled ? 'border-emerald-400/20 bg-emerald-400/[.06] text-emerald-200' : 'border-line text-muted'}`}>{settings.enabled ? 'Enabled' : 'Off'}</span>}
    </div>

    {browserMessage ? <p className="mt-4 rounded-lg border border-line bg-background px-3 py-3 text-xs leading-5 text-muted">The web app cannot place windows over games. Open APX Desktop to configure the overlay. Exclusive fullscreen games may keep ordinary desktop windows underneath the game.</p>
      : loading ? <p role="status" className="mt-4 text-sm text-muted">Loading overlay settings…</p>
      : <div className="mt-5 space-y-5">
        <label className="flex items-start gap-3 rounded-lg border border-line bg-background p-3 text-sm"><input type="checkbox" checked={settings.enabled} disabled={saving} onChange={(event) => void save({ enabled: event.currentTarget.checked }, event.currentTarget.checked ? 'APX Overlay enabled.' : 'APX Overlay disabled.')} className="mt-1 accent-accent"/><span className="font-medium text-ink">Enable APX Overlay<span className="mt-1 block text-xs font-normal leading-5 text-muted">Off by default. When enabled, the passive HUD passes mouse input through to your game.</span></span></label>

        {settings.enabled ? <>
          <div className="grid gap-3 md:grid-cols-2">
            <SettingToggle title="Voice HUD" description="Show participants from the active APX direct or group voice call." checked={settings.voiceHudEnabled} disabled={saving} onChange={(checked) => void save({ voiceHudEnabled: checked })}/>
            <SettingToggle title="Allow interactive mode" description="Enable the global shortcut and overlay controls. Shift + Escape always hides it." checked={settings.interactiveEnabled} disabled={saving} onChange={(checked) => void save({ interactiveEnabled: checked })}/>
            <SettingToggle title="Streamer privacy" description="Hide voice channel and participant identities in the overlay." checked={settings.streamerMode} disabled={saving} onChange={(checked) => void save({ streamerMode: checked })}/>
            <SettingToggle title="Reduced motion" description="Use static speaking states and remove overlay transitions." checked={settings.reducedMotion} disabled={saving} onChange={(checked) => void save({ reducedMotion: checked })}/>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[.04] px-3 py-3"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-200"/><p className="text-xs leading-5 text-emerald-100"><span className="font-medium">Competitive Integrity Mode is active.</span> Phase 1 shows voice communication only. The overlay does not inspect games or provide live tactical coaching.</p></div>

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
            <div className="flex flex-wrap gap-2"><button type="button" disabled={saving} className={`${secondaryButton} py-1.5 text-xs`} onClick={() => void desktopBridge.overlay.setVisible(true)}>Show overlay</button><button type="button" disabled={saving || !settings.interactiveEnabled} className={`${secondaryButton} py-1.5 text-xs`} onClick={() => void desktopBridge.overlay.setInteractive(true)}>Edit layout</button><button type="button" disabled={saving} className={`${secondaryButton} py-1.5 text-xs`} onClick={() => void save({ positionX: 1, positionY: 0, scale: 1, opacity: 0.9, monitorId: 'primary' }, 'Default layout restored.')}>Reset layout</button></div>
            <p className="text-[11px] leading-5 text-muted">In Edit layout, drag the overlay header to place it. Use Shift + Escape to hide it immediately. The HUD is an ordinary always-on-top desktop window and cannot guarantee visibility over exclusive fullscreen games.</p>
          </div>

          <div className="space-y-3 rounded-lg border border-line bg-background p-4">
            <div className="flex items-center gap-2"><ShieldCheck size={14} className="text-accent-soft"/><h3 className="text-sm font-medium text-ink">Global shortcuts</h3></div>
            <p className="text-[11px] leading-5 text-muted">Accelerators use Electron’s supported format. A registration conflict leaves that shortcut inactive and is reported below.</p>
            <div className="space-y-2">{(Object.keys(shortcutLabels) as OverlayShortcutId[]).map((id) => {
              const status = shortcuts?.[id]
              return <div className="grid items-center gap-2 rounded-md border border-line/70 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(110px,155px)_auto]" key={id}>
                <span className="min-w-0 text-xs text-ink">{shortcutLabels[id]}</span>
                <input className={`${field} py-1.5 font-mono text-xs`} aria-label={`${shortcutLabels[id]} shortcut`} value={settings.shortcuts[id].accelerator} maxLength={40} disabled={saving} onChange={(event) => setSettings((current) => ({ ...current, shortcuts: { ...current.shortcuts, [id]: { ...current.shortcuts[id], accelerator: event.currentTarget.value } } }))} onBlur={(event) => updateShortcut(id, { accelerator: event.currentTarget.value.trim() })} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}/>
                <label className="flex items-center gap-1.5 text-[10px] text-muted"><input type="checkbox" checked={settings.shortcuts[id].enabled} disabled={saving} onChange={(event) => updateShortcut(id, { enabled: event.currentTarget.checked })} />Enabled</label>
                <p className={`text-[10px] sm:col-span-3 ${status?.registered ? 'text-emerald-200' : settings.shortcuts[id].enabled ? 'text-amber-200' : 'text-muted'}`}>{status?.registered ? `${status.accelerator} is active` : settings.shortcuts[id].enabled ? `${settings.shortcuts[id].accelerator || 'No shortcut'} is not registered` : 'Disabled'}</p>
              </div>
            })}</div>
          </div>
        </> : <p className="rounded-lg border border-line bg-background px-3 py-3 text-xs leading-5 text-muted">The overlay is off. Enable it to register shortcuts and create the separate HUD window.</p>}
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
