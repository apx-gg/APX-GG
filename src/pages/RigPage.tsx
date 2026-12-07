import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Cpu, Gauge, HardDrive, LayoutDashboard, ListChecks, RefreshCw, ShieldCheck } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { recommendStudioOutput, studioMediaBudget } from '../studio/recordingProfile.ts'
import { StudioOutputControls } from '../studio/StudioOutputControls.tsx'
import { StudioNativeAudioControls } from '../studio/StudioNativeAudioControls.tsx'
import { STUDIO_REPLAY_DURATIONS, type StudioRigConfiguration, type StudioRigSnapshot, type StudioSettings, type StudioSnapshot } from '../studio/types.ts'
import { field, primaryButton, secondaryButton } from '../styles/ui.ts'

type Mode = 'rig' | 'hardware' | 'performance' | 'recording' | 'replay' | 'storage' | 'capabilities' | 'configuration'
const gib = (bytes: number | null | undefined) => bytes == null ? 'Unavailable' : `${(bytes / 1024 ** 3).toFixed(1)} GiB`
const percent = (value: number | null | undefined) => value == null ? 'Unavailable' : `${value.toFixed(1)}%`

export function RigPanel({ mode }: { mode: Mode }) {
  const host = useRef<HTMLDivElement>(null)
  const [snapshot, setSnapshot] = useState<StudioRigSnapshot | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [working, setWorking] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshRef = useRef<((force?: boolean) => Promise<void>) | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  const ownsCalibration = useRef(false)
  useEffect(() => {
    if (!desktopBridge.isAvailable) return
    let live = true
    let running = false
    async function refresh(force = false) {
      if ((!force && running) || document.hidden || !host.current?.getClientRects().length) return
      if (!force) running = true
      try {
        const rig = await desktopBridge.studio.getRig(force)
        if (live) setSnapshot(rig)
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : 'Studio hardware information could not be loaded.')
      } finally { if (!force) running = false }
    }
    refreshRef.current = refresh
    void refresh()
    const timer = window.setInterval(() => void refresh(), mode === 'performance' ? 1000 : 4500)
    return () => {
      live = false
      refreshRef.current = null
      window.clearInterval(timer)
      if (ownsCalibration.current) desktopBridge.studio.cancelCalibration()
    }
  }, [mode])

  async function persistChange(apply: () => Promise<StudioSettings>) {
    setWorking(true); setSaved(''); setError('')
    try {
      const settings = await apply()
      setSnapshot((current) => current && { ...current, settings })
      setSaved('Saved on this device.')
      if (mode === 'configuration') void refreshRef.current?.()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The setting could not be saved.') }
    finally { setWorking(false) }
  }

  const save = (patch: Partial<StudioSettings>) => persistChange(() => desktopBridge.studio.updateSettings(patch))

  async function folder() {
    setError('')
    try {
      await desktopBridge.studio.chooseRecordingsDirectory()
      const rig = await desktopBridge.studio.getRig()
      setSnapshot((current) => current && { ...current, storage: rig.storage, settings: rig.settings })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The folder could not be opened.') }
  }

  async function openFolder() {
    setError('')
    try { await desktopBridge.studio.openRecordingsDirectory() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The recording folder could not be opened.') }
  }

  async function calibrate() {
    setError('')
    setCalibrating(true)
    ownsCalibration.current = true
    try {
      const nativeEncoder = await desktopBridge.studio.calibrateEncoder()
      setSnapshot((current) => current && { ...current, nativeEncoder })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Calibration could not be completed.') }
    finally { ownsCalibration.current = false; setCalibrating(false) }
  }

  const system = snapshot?.system
  const settings = snapshot?.settings
  const busy = Boolean(snapshot?.captureBusy || working)
  const recommended = system && recommendStudioOutput(system, settings?.performancePreference ?? 'balanced')
  const budget = settings && recommended ? studioMediaBudget(settings, recommended) : null
  const recommendationMatches = settings && !settings.output && settings.performancePreference === 'balanced'

  return <div ref={host} className="apx-settings-panel">
    {!desktopBridge.isAvailable ? <p>This category is available in APX Desktop.</p> : !snapshot || !settings || !system ? <p role="status">Reading this device…</p> : <>
      {(mode === 'rig' || mode === 'hardware') && <>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{mode === 'rig' ? 'This device' : 'Detected hardware'}</h2>
          <button type="button" className={secondaryButton} disabled={refreshing} onClick={() => {
            setError('')
            setRefreshing(true)
            void (refreshRef.current?.(true) ?? Promise.resolve()).finally(() => setRefreshing(false))
          }}><RefreshCw size={14} aria-hidden="true" />{refreshing ? 'Refreshing…' : 'Refresh hardware'}</button></div>
        <dl className="apx-rig-metrics">
          <div><dt>Processor</dt><dd>{system.cpuModel ?? 'Unavailable'}</dd><small>{system.cpuManufacturer ?? system.architecture} · {system.physicalCores == null ? 'Physical core count unavailable' : `${system.physicalCores} physical`} · {system.logicalCores ?? 'Unknown'} logical</small>
            {system.maxClockMHz != null && <small className="block">Reported maximum {system.maxClockMHz.toLocaleString()} MHz</small>}</div>
          <div><dt>Physical memory</dt><dd>{gib(system.memoryTotalBytes)}</dd><small>{gib(system.memoryAvailableBytes)} available</small></div>
          <div><dt>Operating system</dt><dd>{system.operatingSystem}</dd><small>{system.architecture}</small></div>
        </dl>
        <h3 className="text-sm font-semibold">Graphics adapters</h3>
        {system.gpuAdapters?.length ? <ul className="apx-rig-detail-list">{system.gpuAdapters.map(({ name, driver }) =>
          <li key={name}><strong>{name}</strong><span>{driver ? `Driver ${driver}` : 'Driver information unavailable'}</span></li>)}</ul>
          : <p className="text-sm text-muted">Graphics adapter details unavailable.</p>}
        <h3 className="text-sm font-semibold">Connected displays</h3>
        <ul className="apx-rig-detail-list">{system.displays.map((display) => <li key={display.id}><strong>{display.label}{display.primary ? ' · Primary' : ''}</strong>
          <span>{Math.round(display.width * display.scaleFactor)} × {Math.round(display.height * display.scaleFactor)} · {display.refreshRate ? `${Math.round(display.refreshRate)} Hz` : 'Refresh unavailable'} · {Math.round(display.scaleFactor * 100)}% scaling</span></li>)}</ul>
        {mode === 'hardware' && <><h3 className="text-sm font-semibold">Audio endpoints</h3>
          {system.audioEndpoints?.length ? <ul className="apx-rig-detail-list">{system.audioEndpoints.map((endpoint, index) => <li key={`${endpoint.direction}:${index}`}>
            <strong>{endpoint.name}</strong><span>{endpoint.direction === 'input' ? 'Input' : 'Output'}{endpoint.multimediaDefault ? ' · Multimedia default' : ''}{endpoint.communicationsDefault ? ' · Communications default' : ''}</span></li>)}</ul>
            : <p className="text-sm text-muted">{system.audioEndpoints ? 'No active audio endpoints detected.' : 'Audio endpoint details unavailable.'}</p>}</>}
        {mode === 'rig' && <div className="apx-rig-callout"><h3 className="font-semibold">Studio configuration</h3>
          <p>{settings.recordingBackend === 'native' ? 'Native — Experimental' : 'Compatibility'} · {settings.output ? 'Manual output' : 'Automatic output'}</p>
          <p className="text-sm text-muted">{snapshot.nativeEncoder?.status === 'verified' ? 'Native H.264 hardware encoding verified by calibration.' : 'Run optional calibration to verify the Native H.264 path.'}</p>
          <Link className={secondaryButton} to="/settings/recording">Studio recording settings</Link></div>}
      </>}
      {mode === 'performance' && <>
        <h2 className="font-semibold">Current resources</h2>
        <dl className="apx-rig-metrics">
          <div><dt>System CPU</dt><dd>{percent(system.systemCpuPercent)}</dd><small>Smoothed system-wide utilization</small></div>
          <div><dt>APX CPU</dt><dd>{percent(system.appCpuPercent)}</dd><small>Sum across Electron processes</small></div>
          <div><dt>APX memory</dt><dd>{gib(system.appMemoryBytes)}</dd><small>Combined Electron working sets</small></div>
          <div><dt>System memory in use</dt><dd>{system.memoryTotalBytes && system.memoryAvailableBytes != null
            ? percent(100 * (system.memoryTotalBytes - system.memoryAvailableBytes) / system.memoryTotalBytes) : 'Unavailable'}</dd></div>
          <div><dt>Native frames encoded</dt><dd>{snapshot.nativeTelemetry?.encodedSamples.toLocaleString() ?? 'No active samples'}</dd>
            <small>{snapshot.nativeTelemetry ? `${snapshot.nativeTelemetry.poolDrops} pool drops · ${snapshot.nativeTelemetry.repeatedFrames} repeated` : 'Available during Native capture'}</small></div>
          <div><dt>GPU engine utilization</dt><dd>Unavailable</dd></div>
        </dl>
        <section className="apx-rig-callout"><h3 className="font-semibold">Active workloads</h3>
          <p>{snapshot.workloads.join(' · ') || 'No tracked workload is active.'}</p>
          <label className="flex items-center gap-2" data-settings-target="gameplay-mode">
            <input type="checkbox" checked={settings.gameplayMode} disabled={working} onChange={(event) => void save({ gameplayMode: event.currentTarget.checked })} />
            Gameplay Mode
          </label><p className="text-sm text-muted">Limits CPU threads and queued work for new local audio waveforms while you play.</p>
        </section>
      </>}
      {mode === 'configuration' && <>
        <fieldset disabled={working} className="grid gap-3">
          <h2 className="font-semibold">Compatibility capture profile</h2>
          <label>Compatibility performance profile
            <select className={field} value={settings.output ? 'manual' : settings.performancePreference ?? 'balanced'}
              onChange={(event) => {
                const value = event.target.value
                if (value === 'manual') void save({ output: recommended ?? null })
                else if (value === 'gameplay-first' || value === 'balanced' || value === 'quality-first') void save({ performancePreference: value, output: null })
              }}><option value="gameplay-first">Gameplay First</option><option value="balanced">Balanced</option>
              <option value="quality-first">Creator First</option><option value="manual">Full Control</option></select>
          </label>
          <p className="text-sm text-muted">Target for the selected profile is {recommended?.height}p · {recommended?.frameRate} fps · {recommended?.bitrateMbps} Mbps. Automatic output accounts for the selected source at capture start.</p>
          {settings.output && <StudioOutputControls snapshot={snapshot} disabled={working} onChange={(output) => void save({ output })} />}
          {snapshot.captureBusy && <p className="text-sm text-muted">Saved output changes apply to the next Compatibility recording.</p>}
        </fieldset>
        <div className="apx-rig-callout">
          <h3 className="font-semibold">Balanced recommendation</h3>
          <p className="text-sm text-muted">Uses the primary display, CPU capacity, installed memory, and Chromium’s encoder feature status. Applying it replaces the manual Compatibility output selection if one is set.</p>
          <button type="button" className={primaryButton} disabled={working || Boolean(recommendationMatches)}
            onClick={() => void persistChange(desktopBridge.studio.applyRecommendedProfile)}>{recommendationMatches ? 'Balanced applied' : 'Apply Balanced recommendation'}</button>
        </div>
        <section className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Configuration history</h3>
            <button type="button" className={secondaryButton} disabled={working || !snapshot.configurationHistory.length}
              onClick={() => void persistChange(desktopBridge.studio.restorePreviousConfiguration)}>Restore previous configuration</button>
          </div>
          {snapshot.configurationHistory.length ? <ol className="apx-rig-detail-list">{snapshot.configurationHistory.slice(0, 5).map((change, index) => (
            <li key={`${change.at}:${index}`}><strong>{change.reason === 'recommendation' ? 'Applied recommendation' : change.reason === 'restore' ? 'Restored configuration' : 'Changed configuration'}</strong>
              <span>{describeConfiguration(change.before)} → {describeConfiguration(change.after)} · {new Date(change.at).toLocaleString()}</span>
            </li>
          ))}</ol> : <p className="text-sm text-muted">Changes to Compatibility output and Gameplay Mode appear here.</p>}
        </section>
      </>}
      {mode === 'capabilities' && <>
        <h2 className="font-semibold">Media capability checks</h2>
        <dl className="apx-rig-detail-list">
          <div><dt>Native H.264 · 1080p60 test</dt><dd>{snapshot.nativeTelemetry?.hardware === 'confirmed' ? 'Hardware encoder active'
            : snapshot.nativeEncoder?.status === 'verified' ? 'Hardware encoding verified' : snapshot.nativeEncoder?.status === 'failed' ? 'Calibration failed'
              : snapshot.nativeEncoder?.status === 'unconfirmed' ? 'Encoded footage decoded successfully · hardware unconfirmed'
                : snapshot.canCalibrate ? 'Available to test' : 'Unavailable in this build'}</dd></div>
          <div><dt>Chromium hardware video encode</dt><dd>{system.hardwareVideoEncoding ? 'Enabled by Chromium · runtime encoder unverified' : 'Unavailable'}</dd></div>
          <div><dt>Native HEVC and AV1 capture</dt><dd>Unavailable</dd></div>
          <div><dt>Hardware decoder verification</dt><dd>Unavailable</dd></div>
        </dl>
        {snapshot.nativeEncoder?.testedAt && <p className="text-sm text-muted">Last tested {new Date(snapshot.nativeEncoder.testedAt).toLocaleString()}
          {snapshot.nativeEncoder.frames != null && ` · ${snapshot.nativeEncoder.frames} submitted frames in ${((snapshot.nativeEncoder.wallMs ?? 0) / 1000).toFixed(2)} seconds`}</p>}
        <p className="text-sm text-muted">Calibration encodes generated video and checks that it plays back. It takes about five seconds of test footage and leaves your recording settings in place.</p>
        <div className="flex flex-wrap gap-2">{calibrating
          ? <><p role="status">Testing Native H.264…</p><button type="button" className={secondaryButton} onClick={() => desktopBridge.studio.cancelCalibration()}>Cancel calibration</button></>
          : <button type="button" className={primaryButton} disabled={!snapshot.canCalibrate || busy || settings.gameplayMode}
            onClick={() => void calibrate()}>Run encoder calibration</button>}</div>
      </>}
      {mode === 'recording' && <fieldset disabled={busy} className="grid gap-4" data-settings-target="recording-engine">
        <h2 className="font-semibold">Capture engine and output</h2>
        <label>Foundation<select className={field} value={settings.foundation ?? 'simple'} onChange={(e) => void save({ foundation: e.target.value as StudioSettings['foundation'] })}>
          <option value="simple">Simple</option><option value="custom">Custom</option><option value="advanced">Advanced</option></select></label>
        <label>Recording engine<select className={field} value={settings.recordingBackend} onChange={(e) => void save({ recordingBackend: e.target.value as StudioSettings['recordingBackend'] })}>
          <option value="auto">Automatic</option><option value="chromium">Compatibility</option><option value="native" disabled={!snapshot.canCalibrate}>Native — Experimental</option></select></label>
        {settings.recordingBackend !== 'native' ? <StudioOutputControls snapshot={snapshot} disabled={busy} onChange={(output) => void save({ output })} /> : <>
          <StudioNativeAudioControls settings={settings} disabled={busy} onChange={(patch) => void save(patch)} selectClass={field} />
          <label><input type="checkbox" checked={settings.nativeRemux} onChange={(e) => void save({ nativeRemux: e.target.checked })} /> Remux to standard MP4 after recording</label>
        </>}
        <Link className={secondaryButton} to="/settings/storage">Recording folder</Link>
      </fieldset>}
      {mode === 'replay' && <fieldset disabled={busy} className="grid gap-4">
        <h2 className="font-semibold">Rolling replay buffer</h2>
        <label data-settings-target="replay-duration">Replay duration<select className={field} value={settings.replayDurationSeconds} onChange={(e) => void save({ replayDurationSeconds: Number(e.target.value) })}>
          {STUDIO_REPLAY_DURATIONS.map((duration) => <option key={duration} value={duration}>{duration} seconds</option>)}</select></label>
        <label><input type="checkbox" checked={settings.capturePreference === 'both'} onChange={(e) => void save({ capturePreference: e.target.checked ? 'both' : 'full-session' })} /> Keep a replay buffer while recording</label>
        {budget && <p className="text-sm text-muted">Estimated encoded buffer size {Math.round(budget.replayBytes / 1e6)} MB at the configured bitrate, including audio and estimated container overhead.</p>}
        <div className="flex flex-wrap gap-2"><Link className={secondaryButton} to="/settings/keybinds">Save Replay shortcut</Link>
          <Link className={secondaryButton} to="/settings/storage">Replay storage</Link></div>
      </fieldset>}
      {mode === 'replay' && <section className="grid gap-3 border-t border-line pt-4">
        <h2 className="font-semibold">Recording highlights</h2>
        <p className="text-sm text-muted">Mark a highlight during an active full recording. Studio saves the timestamp with the recording for use in Editor.</p>
        <p className="text-xs text-muted">Default clip ranges apply when making new clips from markers. Individual edits take precedence.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {([
            ['highlightBeforeSeconds', 'Default seconds before', 0],
            ['highlightAfterSeconds', 'Default seconds after', 0.1],
          ] as const).map(([key, label, min]) => <label key={key}>{label}
            <input className={field} key={settings[key]} defaultValue={settings[key]} disabled={working} type="number" min={min} max={300} step={0.1}
              onBlur={(event) => {
                const value = event.currentTarget.valueAsNumber
                if (Number.isFinite(value) && value >= min && value <= 300 && value !== settings[key]) void save({ [key]: value })
                else event.currentTarget.value = String(settings[key])
              }} />
          </label>)}
        </div>
        <div className="flex flex-wrap gap-2"><Link className={secondaryButton} to="/settings/keybinds">Mark Highlight shortcut</Link>
          <Link className={secondaryButton} to="/settings/notifications">Highlight confirmations</Link>
          <Link className={secondaryButton} to="/settings/overlay">Confirmation sound</Link></div>
      </section>}
      {mode === 'storage' && <section className="grid gap-3" data-settings-target="recording-folder">
        <h2 className="font-semibold">Recording destination</h2>
        <p className="break-all text-sm text-muted">{snapshot.storage.directory ?? 'Studio-managed storage'}</p>
        {snapshot.storage.directory && !snapshot.storage.exists && <p role="alert">The recording folder is unavailable. Reconnect the drive or choose another folder.</p>}
        {snapshot.storage.exists && !snapshot.storage.writable && <p role="alert">This folder is read-only. Choose a writable recording folder.</p>}
        <StudioVolumeCapacity storage={snapshot.storage} bytesPerSecond={budget?.bytesPerSecond ?? null} />
        <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy} onClick={() => void folder()}>Choose recording folder</button>
          {snapshot.storage.exists && <button type="button" className={secondaryButton} onClick={() => void openFolder()}>Open folder</button>}</div>
        <h3 className="mt-3 text-sm font-semibold">Connected volumes</h3>
        {system.volumes?.length ? <ul className="apx-rig-detail-list">{system.volumes.map((volume) => <li key={volume.mount}>
          <strong>{volume.mount} {volume.label}</strong><span>{volume.type} · {gib(volume.totalBytes - volume.availableBytes)} used · {gib(volume.availableBytes)} free · {gib(volume.totalBytes)} total</span></li>)}</ul>
          : <p className="text-sm text-muted">Connected volume inventory unavailable.</p>}
      </section>}
      {busy && !working && (mode === 'recording' || mode === 'replay' || mode === 'storage') && <p role="status" className="text-sm text-muted">Finish the active capture to change its settings.</p>}
    </>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}{saved && <p role="status">{saved}</p>}
  </div>
}

function describeConfiguration(configuration: StudioRigConfiguration) {
  const { output, performancePreference, gameplayMode } = configuration
  const profile = output ? `Manual ${output.height}p/${output.frameRate} · ${output.bitrateMbps} Mbps · ${output.codec}`
    : performancePreference === 'gameplay-first' ? 'Gameplay First'
      : performancePreference === 'quality-first' ? 'Creator First' : 'Balanced'
  return gameplayMode ? `${profile}, Gameplay Mode on` : profile
}

function StudioVolumeCapacity({ storage, bytesPerSecond }: { storage: StudioSnapshot['storage']; bytesPerSecond: number | null }) {
  const { totalBytes, usedBytes, availableBytes } = storage
  if (!totalBytes || usedBytes == null || availableBytes === null) return <p className="text-sm text-muted">Volume capacity is unavailable. Choose a recording folder to check its drive.</p>
  const hours = bytesPerSecond && Math.max(0, availableBytes - 1024 ** 3) / bytesPerSecond / 3600
  return <div className="grid gap-2">
    <h3 className="text-sm font-semibold">Recording volume capacity</h3>
    <div className="apx-settings-capacity" aria-hidden="true"><span style={{ width: `${usedBytes / totalBytes * 100}%` }} />
      <span style={{ width: `${availableBytes / totalBytes * 100}%` }} /></div>
    <p className="flex flex-wrap gap-x-4 text-sm"><span><strong>{gib(usedBytes)}</strong> used</span>
      <span><strong>{gib(availableBytes)}</strong> available</span><span><strong>{gib(totalBytes)}</strong> total</span></p>
    {hours !== null && <p className="text-xs text-muted">Estimated {hours.toFixed(1)} hours at the target output, allowing 1 GiB of headroom. Actual usage varies with the footage.</p>}
  </div>
}

export function RigPage() {
  return <section className="apx-settings-content"><div className="apx-settings-page">
    <header className="apx-settings-header"><span className="apx-settings-category-icon"><Gauge size={24} aria-hidden="true" /></span>
      <div><h1>My Rig</h1><p>Hardware, capture capabilities, and device configuration.</p></div></header>
    <RigDashboard />
  </div></section>
}

const rigTabs = [
  { mode: 'rig', title: 'Overview', icon: LayoutDashboard }, { mode: 'hardware', title: 'Hardware', icon: Cpu },
  { mode: 'performance', title: 'Performance', icon: Activity }, { mode: 'storage', title: 'Storage', icon: HardDrive },
  { mode: 'capabilities', title: 'Capabilities', icon: ShieldCheck }, { mode: 'configuration', title: 'Configuration', icon: ListChecks },
] as const

export function RigDashboard({ initialMode = 'rig' }: { initialMode?: typeof rigTabs[number]['mode'] }) {
  const [mode, setMode] = useState(initialMode)
  return <>
    <nav className="apx-rig-nav" aria-label="My Rig sections">
      {rigTabs.map(({ mode: id, title, icon: Icon }) => <button className={secondaryButton} type="button" key={id}
        aria-pressed={mode === id} onClick={() => setMode(id)}><Icon size={15} aria-hidden="true" />{title}</button>)}
    </nav>
    <RigPanel key={mode} mode={mode} />
  </>
}
