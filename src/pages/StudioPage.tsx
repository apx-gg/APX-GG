import {Link} from "react-router-dom"
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, ShieldAlert } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { primaryButton } from '../styles/ui.ts'
import type { StudioSettings, StudioSnapshot } from '../studio/types.ts'
import { recommendStudioOutput } from '../studio/recordingProfile.ts'
import { StudioWorkspace } from '../studio/StudioWorkspace.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { useAppState } from '../context/AppState.tsx'

export function StudioPage({ active }: { active: boolean }) {
  if (!desktopBridge.isAvailable) return null
  return <DesktopStudioPage active={active} />
}

function DesktopStudioPage({ active }: { active: boolean }) {
  const { user } = useAuth()
  const { selectedGameId } = useAppState()
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeClock, setActiveClock] = useState<{ recordingId: string | null; seconds: number }>({ recordingId: null, seconds: 0 })
  const onboardingHeadingRef = useRef<HTMLHeadingElement>(null)

  const refresh = useCallback(async () => {
    const current = await desktopBridge.studio.getSnapshot()
    setSnapshot(current)
    return current
  }, [])

  useEffect(() => {
    let active = true
    void desktopBridge.studio.getSnapshot().then((current) => {
      if (active) setSnapshot(current)
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Studio could not read local settings.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const refreshAfterStudioChange = () => {
      void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : 'Studio could not refresh its local state.'))
    }
    window.addEventListener('apx-studio-changed', refreshAfterStudioChange)
    return () => window.removeEventListener('apx-studio-changed', refreshAfterStudioChange)
  }, [refresh])

  const onboardingVisible = snapshot?.settings.onboardingComplete === false
  const recordingState = snapshot?.runtime.recordingState ?? 'idle'
  const captureActive = recordingState === 'recording' || recordingState === 'buffering' || recordingState === 'paused'
  const activeRecordingId = snapshot?.runtime.activeRecordingId ?? null
  const runtimeElapsedSeconds = snapshot?.runtime.activeElapsedSeconds ?? 0
  const nativeBackend = snapshot?.runtime.backend === 'native'
  const nativeActive = nativeBackend && (Boolean(activeRecordingId) || Boolean(snapshot?.runtime.nativeStarting))
  const activeSeconds = captureActive && !nativeBackend
    ? Math.max(runtimeElapsedSeconds, activeClock.recordingId === activeRecordingId ? activeClock.seconds : runtimeElapsedSeconds)
    : runtimeElapsedSeconds

  useEffect(() => {
    if (!captureActive || nativeBackend || recordingState === 'paused') return
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setActiveClock({ recordingId: activeRecordingId, seconds: runtimeElapsedSeconds + Math.floor((Date.now() - startedAt) / 1000) })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [activeRecordingId, captureActive, nativeBackend, recordingState, runtimeElapsedSeconds])

  useEffect(() => {
    if (!nativeActive) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const native = await desktopBridge.studio.nativeStatus()
        if (stopped) return
        if (native.phase === 'idle') { await refresh(); return }
        setSnapshot((current) => current?.runtime.activeRecordingId === native.id ? {
          ...current,
          runtime: {
            ...current.runtime,
            nativeStarting: native.phase === 'starting',
            recordingState: native.phase === 'starting' ? 'idle' : native.phase,
            activeElapsedSeconds: native.elapsed,
            nativeTelemetry: native.telemetry,
            bytesWritten: native.telemetry?.outputBytes ?? 0,
            audioTrackCount: native.telemetry?.audioTracks ?? 0,
            canSaveReplay: native.canSaveReplay,
            nativeReplayShortcut: native.replayShortcut,
            captureError: native.error,
            reason: native.health ?? 'Windows Graphics Capture · H.264 MP4',
          },
        } : current)
      } catch { /* Keep the last good status while the worker responds. */ }
      if (!stopped) timer = setTimeout(poll, active && !document.hidden ? 750 : 1500)
    }
    timer = setTimeout(poll, 750)
    return () => { stopped = true; clearTimeout(timer) }
  }, [active, nativeActive, refresh])

  useEffect(() => {
    if (active && onboardingVisible) document.documentElement.dataset.apxStudioOnboarding = 'true'
    return () => { delete document.documentElement.dataset.apxStudioOnboarding }
  }, [active, onboardingVisible])

  useEffect(() => {
    if (active && onboardingVisible) onboardingHeadingRef.current?.focus()
  }, [active, onboardingVisible])

  async function save(patch: Partial<StudioSettings>) {
    setSaving(true)
    setError(null)
    try {
      await desktopBridge.studio.updateSettings(patch)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Studio settings could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function runCaptureAction(action: () => Promise<unknown>, fallback: string): Promise<boolean> {
    setSaving(true)
    setError(null)
    try {
      await action()
      await refresh()
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback)
      await refresh().catch(() => undefined)
      return false
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="space-y-4" aria-busy="true"><div className="h-8 w-40 animate-pulse rounded bg-white/[.06]" /><div className="h-48 animate-pulse rounded-2xl border border-line bg-card" /><div className="grid gap-4 md:grid-cols-2"><div className="h-52 animate-pulse rounded-xl border border-line bg-card" /><div className="h-52 animate-pulse rounded-xl border border-line bg-card" /></div></div>
  }

  if (!snapshot) {
    return <section className="mx-auto max-w-xl py-14 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-accent/30 bg-accent/10 text-accent-soft"><ShieldAlert size={24} aria-hidden="true" /></span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight text-ink">Studio couldn’t load local settings.</h1>
      <p className="mt-2 text-sm leading-6 text-muted">{error ?? 'Check the APX Desktop connection and try again.'}</p>
      <button type="button" className={`${primaryButton} mx-auto mt-5`} onClick={() => {
        setLoading(true)
        setError(null)
        void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : 'Studio could not read local settings.')).finally(() => setLoading(false))
      }}>Try again <ArrowRight size={15} aria-hidden="true" /></button>
    </section>
  }

  const recommended = recommendStudioOutput(snapshot.system, snapshot.settings.performancePreference)

  return <div className={`apx-studio-root relative h-full min-h-0 ${onboardingVisible ? 'apx-studio-onboarding-root' : ''}`}>
    <div className={`h-full min-h-0 transition-opacity duration-500 motion-reduce:transition-none ${onboardingVisible ? 'pointer-events-none opacity-20' : 'opacity-100'}`} aria-hidden={onboardingVisible} inert={onboardingVisible}>
      <StudioWorkspace
        active={active}
        snapshot={snapshot}
        gameId={selectedGameId}
        playerId={user?.id ?? 'local'}
        saving={saving}
        activeSeconds={activeSeconds}
        onSave={(patch) => { void save(patch) }}
        onCapture={runCaptureAction}
        onError={setError}
      />
    </div>

    {error ? <div role="alert" className="fixed bottom-5 left-1/2 z-[90] w-[min(560px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-red-500/30 bg-[#241015] px-4 py-3 text-sm text-red-100 shadow-2xl">{error}</div> : null}

    {onboardingVisible ? <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-background p-4">
      <form aria-labelledby="studio-onboarding-title" className="w-full max-w-xl space-y-5 rounded-xl border border-line bg-card p-6 sm:p-8" onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void save({
          onboardingComplete: true,
          onboardingStep: 7,
          foundation: data.get('foundation') as StudioSettings['foundation'],
          capturePreference: snapshot.settings.capturePreference ?? 'full-session',
        })
      }}>
        <h2 ref={onboardingHeadingRef} id="studio-onboarding-title" tabIndex={-1} className="text-2xl font-semibold text-ink">Set up APX Studio</h2>
        <p className="text-sm text-muted">APX recommends recording settings for this PC. Your setup is saved for this Windows user.</p>
        <Link className="text-sm underline" to="/library">Launch profiles · choose a game and open Game Hub Settings</Link>
        <p className="rounded-md border border-line bg-background p-3 text-sm text-ink">
          {snapshot.system.cpuModel} ? {snapshot.system.logicalCores ?? 'Unknown'} logical cores ? {Math.round((snapshot.system.memoryTotalBytes ?? 0) / 1024 ** 3)} GB RAM
        </p>
        <p className="text-sm text-muted">{recommended.height}p ? {recommended.frameRate} fps ? {recommended.bitrateMbps} Mbps target</p>
        <label className="block text-sm text-ink">
          Workspace layout
          <select name="foundation" className="apx-studio-select mt-2 block w-full" defaultValue={snapshot.settings.foundation ?? 'simple'}>
            <option value="simple">Simple</option>
            <option value="custom">Custom</option>
            <option value="advanced">Advanced</option>
          </select>
        </label>
        <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving?' : 'Save setup and open Studio'} <ArrowRight size={15} aria-hidden="true" /></button>
      </form>
    </div> : null}
  </div>
}
