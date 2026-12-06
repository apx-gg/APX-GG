import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, FolderOpen, HardDrive, ShieldAlert, Sparkles } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { primaryButton, secondaryButton } from '../styles/ui.ts'
import { STUDIO_REPLAY_DURATIONS, type StudioCapturePreference, type StudioFoundation, type StudioPerformancePreference, type StudioSettings, type StudioSnapshot } from '../studio/types.ts'
import { StudioWorkspace } from '../studio/StudioWorkspace.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { useAppState } from '../context/AppState.tsx'

const tour = [
  { title: 'Capture your gameplay.', body: 'Keep a full session when you want the story, or save only the moments you choose.' },
  { title: 'Save the moments.', body: 'Choose whether you want full sessions, short replays, or both. Recording starts only after you explicitly start it.' },
  { title: 'Mark highlights.', body: 'Drop a timestamp into a full-session recording without creating another video file.' },
  { title: 'Create your content.', body: 'Review recordings, mark ranges, export a trimmed clip, or download the original.' },
  { title: 'Share with your people.', body: 'APX Clips is available when you choose to upload. Nothing is sent automatically.' },
]

const foundations: { id: StudioFoundation; name: string; tagline: string; description: string }[] = [
  { id: 'simple', name: 'Simple', tagline: 'We do the work for you.', description: 'A clear preview, source selection, essential audio, and recording controls.' },
  { id: 'custom', name: 'Custom', tagline: 'Your system, your space.', description: 'Add compact scene, source, and audio docks around the preview.' },
  { id: 'advanced', name: 'Advanced', tagline: 'Your control. Your Studio.', description: 'The complete browser workspace with detailed source and recording state.' },
]

const performanceChoices: { id: StudioPerformancePreference; name: string; description: string }[] = [
  { id: 'gameplay-first', name: 'Gameplay first', description: 'Favor responsiveness and steady frame times.' },
  { id: 'balanced', name: 'Balanced', description: 'Balance gameplay performance with recording detail.' },
  { id: 'quality-first', name: 'Quality first', description: 'Favor recording quality within your system’s capabilities.' },
]

const captureChoices: { id: StudioCapturePreference; name: string; description: string }[] = [
  { id: 'full-session', name: 'Capture everything', description: 'Keep a complete local recording of each session.' },
  { id: 'moments', name: 'Capture the moments', description: 'Use instant replay and save individual moments.' },
  { id: 'both', name: 'The best of both', description: 'Record full sessions and keep a rolling replay buffer.' },
]

const onboardingCopy = [
  { eyebrow: 'APX STUDIO', title: 'Welcome to Studio.', body: 'Just you, your game, and your audience.' },
  { eyebrow: 'QUICK TOUR', title: 'A creative space built around you.', body: 'Capture, remember, shape, and share your gameplay on your terms.' },
  { eyebrow: 'YOUR FOUNDATION', title: 'Let’s pick your foundation.', body: 'Choose how much of the Studio workspace you want in view. Capture stays on the same browser engine.' },
  { eyebrow: 'PERFORMANCE', title: 'Play the way you want.', body: 'Save a performance preference for future native capture settings. Browser capture quality remains controlled by your browser.' },
  { eyebrow: 'CAPTURE', title: 'What do you want to keep?', body: 'Choose a starting preference. You can change it at any time.' },
  { eyebrow: 'HIGHLIGHTS', title: 'Choose the moments that matter.', body: 'Highlights are manual timestamp markers tied to a full-session recording. APX does not analyze or classify your gameplay.' },
  { eyebrow: 'STORAGE', title: 'Your recordings stay yours.', body: 'Browser recordings stay in this browser profile until you download a copy.' },
  { eyebrow: 'READY', title: 'Your Studio is ready.', body: 'Your workspace and local preferences are saved on this device.' },
]

function formatBytes(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes)) return 'Unavailable'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1 }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
}

function selectedClass(selected: boolean) {
  return `group w-full rounded-xl border p-4 text-left transition-[background-color,border-color,transform] duration-200 hover:-translate-y-0.5 ${selected ? 'border-accent bg-accent/10' : 'border-line bg-background/70 hover:border-accent/40 hover:bg-white/[.035]'}`
}

export function StudioPage() {
  const { user } = useAuth()
  const { selectedGameId } = useAppState()
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeClock, setActiveClock] = useState<{ recordingId: string | null; seconds: number }>({ recordingId: null, seconds: 0 })
  const onboardingDialogRef = useRef<HTMLDivElement>(null)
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

  const settings = snapshot?.settings
  const step = settings?.onboardingStep ?? 0
  const copy = onboardingCopy[Math.min(7, Math.max(0, step))]
  const onboardingVisible = Boolean(settings && !settings.onboardingComplete)
  const recordingState = snapshot?.runtime.recordingState ?? 'idle'
  const captureActive = recordingState === 'recording' || recordingState === 'buffering' || recordingState === 'paused'
  const activeRecordingId = snapshot?.runtime.activeRecordingId ?? null
  const runtimeElapsedSeconds = snapshot?.runtime.activeElapsedSeconds ?? 0
  const activeSeconds = captureActive
    ? Math.max(runtimeElapsedSeconds, activeClock.recordingId === activeRecordingId ? activeClock.seconds : runtimeElapsedSeconds)
    : runtimeElapsedSeconds

  useEffect(() => {
    if (!captureActive || recordingState === 'paused') return
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setActiveClock({ recordingId: activeRecordingId, seconds: runtimeElapsedSeconds + Math.floor((Date.now() - startedAt) / 1000) })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [activeRecordingId, captureActive, recordingState, runtimeElapsedSeconds])

  useEffect(() => {
    document.documentElement.dataset.apxStudioOnboarding = String(onboardingVisible)
    return () => { delete document.documentElement.dataset.apxStudioOnboarding }
  }, [onboardingVisible])

  useEffect(() => {
    if (onboardingVisible) onboardingHeadingRef.current?.focus()
  }, [onboardingVisible, step])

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

  async function advance(nextStep: number) {
    await save({ onboardingStep: nextStep })
  }

  async function chooseDirectory() {
    setSaving(true)
    setError(null)
    try {
      const chosen = await desktopBridge.studio.chooseRecordingsDirectory()
      if (chosen) await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The recordings folder could not be selected.')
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

  return <div className={`apx-studio-root relative h-full min-h-0 ${onboardingVisible ? 'apx-studio-onboarding-root' : ''}`}>
    <div className={`h-full min-h-0 transition-opacity duration-500 motion-reduce:transition-none ${onboardingVisible ? 'pointer-events-none opacity-20' : 'opacity-100'}`} aria-hidden={onboardingVisible} inert={onboardingVisible}>
      <StudioWorkspace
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

    {onboardingVisible ? <div ref={onboardingDialogRef} className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-[#070708] p-4 sm:p-8" role="dialog" aria-modal="true" aria-labelledby="studio-onboarding-title" onKeyDown={(event) => {
      if (event.key !== 'Tab') return
      const controls = onboardingDialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')
      if (!controls?.length) { event.preventDefault(); onboardingHeadingRef.current?.focus(); return }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === onboardingHeadingRef.current)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }}>
      <div aria-hidden="true" className="apx-studio-onboarding-glow pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full" />
      <div className="relative w-full max-w-3xl py-8">
        <div className="mb-10 flex items-center justify-between gap-4"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-accent-soft">APX <span className="text-muted">/</span> Studio setup</p><div className="flex items-center gap-2" aria-label={`Step ${step + 1} of ${onboardingCopy.length}`}>{onboardingCopy.map((_, index) => <span key={index} className={`h-1 rounded-full transition-[width,background-color] duration-300 ${step === index ? 'w-7 bg-accent' : index < step ? 'w-3 bg-accent/55' : 'w-3 bg-white/15'}`} />)}</div></div>
        <div key={step} className="apx-studio-step">
          <p className="text-[10px] font-semibold uppercase tracking-[.25em] text-muted">{copy.eyebrow}</p>
          <h2 ref={onboardingHeadingRef} id="studio-onboarding-title" tabIndex={-1} className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-ink outline-none sm:text-5xl">{copy.title}</h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">{copy.body}</p>

          {step === 0 ? <p className="mt-8 text-xs text-muted">Your setup is saved locally as you go.</p> : null}

          {step === 1 ? <div className="mt-8 grid gap-3 sm:grid-cols-2">{tour.map((item, index) => <article key={item.title} className="rounded-xl border border-line bg-white/[.025] p-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-accent-soft">0{index + 1}</p><h3 className="mt-3 text-sm font-semibold text-ink">{item.title}</h3><p className="mt-1 text-xs leading-5 text-muted">{item.body}</p></article>)}</div> : null}

          {step === 2 ? <div className="mt-8 grid gap-3 md:grid-cols-3">{foundations.map((foundation) => <button key={foundation.id} type="button" aria-pressed={settings?.foundation === foundation.id} onClick={() => void save({ foundation: foundation.id })} className={selectedClass(settings?.foundation === foundation.id)}><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-ink">{foundation.name}</span>{settings?.foundation === foundation.id ? <Check size={16} className="text-accent-soft" aria-label="Selected" /> : null}</span><span className="mt-3 block text-xs font-medium text-ink">{foundation.tagline}</span><span className="mt-2 block text-xs leading-5 text-muted">{foundation.description}</span></button>)}</div> : null}

          {step === 3 ? <div className="mt-8 grid gap-3 md:grid-cols-3">{performanceChoices.map((choice) => <button key={choice.id} type="button" aria-pressed={settings?.performancePreference === choice.id} onClick={() => void save({ performancePreference: choice.id })} className={selectedClass(settings?.performancePreference === choice.id)}><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold capitalize text-ink">{choice.name}</span>{settings?.performancePreference === choice.id ? <Check size={16} className="text-accent-soft" aria-label="Selected" /> : null}</span><span className="mt-2 block text-xs leading-5 text-muted">{choice.description}</span></button>)}</div> : null}

          {step === 4 ? <>
            <div className="mt-8 grid gap-3 md:grid-cols-3">{captureChoices.map((choice) => <button key={choice.id} type="button" aria-pressed={settings?.capturePreference === choice.id} onClick={() => void save({ capturePreference: choice.id })} className={selectedClass(settings?.capturePreference === choice.id)}><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-ink">{choice.name}</span>{settings?.capturePreference === choice.id ? <Check size={16} className="text-accent-soft" aria-label="Selected" /> : null}</span><span className="mt-2 block text-xs leading-5 text-muted">{choice.description}</span></button>)}</div>
            {settings?.capturePreference !== 'full-session' ? <section className="mt-5 rounded-xl border border-line bg-white/[.025] p-4" aria-labelledby="studio-replay-duration-title"><div className="flex flex-wrap items-baseline justify-between gap-3"><div><h3 id="studio-replay-duration-title" className="text-sm font-medium text-ink">Replay window</h3><p className="mt-1 text-xs text-muted">The browser keeps this rolling capture window in local Studio storage.</p></div><span className="text-xs text-accent-soft">{settings?.replayDurationSeconds ?? 60} seconds</span></div><div className="mt-4 flex flex-wrap gap-2">{STUDIO_REPLAY_DURATIONS.map((seconds) => <button key={seconds} type="button" aria-pressed={settings?.replayDurationSeconds === seconds} disabled={saving} onClick={() => void save({ replayDurationSeconds: seconds })} className={`rounded-lg border px-3 py-2 text-xs transition-colors ${settings?.replayDurationSeconds === seconds ? 'border-accent bg-accent/10 text-ink' : 'border-line text-muted hover:border-accent/40 hover:text-ink'}`}>{seconds < 60 ? `${seconds}s` : `${seconds / 60}m`}</button>)}</div></section> : null}
          </> : null}

          {step === 5 ? <div className="mt-8 rounded-xl border border-line bg-white/[.025] p-5"><div className="flex items-start gap-3"><Sparkles size={18} className="mt-0.5 shrink-0 text-accent-soft" aria-hidden="true" /><div><p className="text-sm font-medium text-ink">A highlight is your marker.</p><p className="mt-2 text-xs leading-5 text-muted">During a full recording, mark a moment with a timestamp. In the Editor, jump to it or use it to choose a trim range. Studio does not label or analyze your gameplay.</p></div></div><p className="mt-4 text-[11px] text-muted">This preference screen doesn’t start capture or request recording permission.</p></div> : null}

          {step === 6 ? <div className="mt-8 rounded-xl border border-line bg-white/[.025] p-5"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="text-sm font-medium text-ink">{snapshot.storage.scope === 'browser-origin' ? 'Browser Studio library' : 'Recordings folder'}</p><p className="mt-2 break-all text-xs leading-5 text-muted">{snapshot.storage.directory ?? snapshot.storage.label ?? 'No folder selected'}</p>{snapshot.storage.scope === 'browser-origin' ? <p className="mt-2 text-xs text-muted">{formatBytes(snapshot.storage.availableBytes)} estimated origin storage remaining. Browser storage quotas can change.</p> : snapshot.storage.writable ? <p className="mt-2 text-xs text-emerald-300">{formatBytes(snapshot.storage.availableBytes)} available · folder is writable</p> : <p className="mt-2 text-xs text-muted">Select a writable folder. Studio scans only this folder and its direct files.</p>}</div><HardDrive size={20} className="shrink-0 text-accent-soft" aria-hidden="true" /></div>{snapshot.storage.scope === 'folder' ? <button type="button" className={`${secondaryButton} mt-5`} disabled={saving} onClick={() => void chooseDirectory()}><FolderOpen size={15} aria-hidden="true" /> Choose folder</button> : null}</div> : null}

          {step === 7 ? <div className="mt-8 rounded-xl border border-accent/25 bg-accent/[.06] p-5"><p className="flex items-center gap-2 text-sm font-semibold text-ink"><Check size={17} className="text-accent-soft" aria-hidden="true" /> Setup saved on this device</p><p className="mt-2 text-xs leading-5 text-muted">Your workspace and preferences are ready. {snapshot.runtime.captureMethod === 'browser' ? 'Browser display capture is available. Native desktop capture and detailed encoder controls are not included in this build.' : snapshot.runtime.reason}</p></div> : null}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
          <button type="button" className={secondaryButton} disabled={saving || step === 0} onClick={() => void advance(Math.max(0, step - 1))}><ChevronLeft size={15} aria-hidden="true" /> Back</button>
          {step < 7 ? <button type="button" className={primaryButton} disabled={saving || (step === 2 && !settings?.foundation) || (step === 3 && !settings?.performancePreference) || (step === 4 && !settings?.capturePreference) || (step === 6 && snapshot.storage.scope === 'folder' && !snapshot.storage.writable)} onClick={() => void advance(step + 1)}>{saving ? 'Saving…' : step === 6 ? 'Review your Studio' : 'Continue'} <ArrowRight size={15} aria-hidden="true" /></button> : <button type="button" className={primaryButton} disabled={saving} onClick={() => void save({ onboardingComplete: true, onboardingStep: 7 })}>Enter Studio <ArrowRight size={15} aria-hidden="true" /></button>}
        </div>
        <p className="mt-5 text-center text-[10px] uppercase tracking-[.18em] text-subtle">{step === 6 ? 'Your files stay local' : `Step ${step + 1} · ${onboardingCopy.length}`}</p>
      </div>
    </div> : null}
  </div>
}
