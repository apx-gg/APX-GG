import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Gamepad2, Link2, Users, Volume2 } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { useAppState } from '../context/AppState.tsx'
import { Logo } from '../components/Logo.tsx'
import { supabase } from '../lib/supabase.ts'
import { addProfileGame } from '../services/social.ts'
import { playNotificationPing } from '../lib/notificationSound.ts'
import { card, primaryButton, secondaryButton } from '../styles/ui.ts'

const steps = [
  ['Welcome to APX', 'Built by gamers. For gamers.', 'Welcome to a gaming ecosystem built around the people who make gaming what it is.'],
  ['The APX vision', 'Your game. Your people. Your APX.', 'APX brings players, teams, communities, creators, and competitive gaming together. Some parts are available now; others are still being built with the community.'],
  ['Were you invited?', 'Give credit to the person who brought you here.', 'Referral rewards are not active yet. You can skip this for now and still join APX.'],
  ['Build your APX identity', 'Make your profile feel like you.', 'Your username and display name are ready. You can add a photo, banner, and bio any time from your profile.'],
  ['Choose your games', 'What do you play?', 'Pick a few games to help APX learn what matters to you. You can change these later.'],
  ['Your platforms', 'Where do you play?', 'Choose any platforms you use. You can update this later.'],
  ['Your player style', 'What do you enjoy about gaming?', 'Pick the parts of gaming you want APX to make easier to discover.'],
  ['Make APX yours', 'Your preferences stay in your control.', 'APX currently follows your device appearance and accessibility preferences. More controls are being developed.'],
  ['Privacy comes first', 'Your account, your boundaries.', 'You can manage presence and account security in Settings. We will not expose new privacy controls until they are supported.'],
  ['Find your people', 'Gaming is better together.', 'Use Friends to find players by username, send requests, and share your profile link. No invitations are sent without your choice.'],
  ['We’re building this together', 'APX is in beta, and your voice matters.', 'Some features are available, others are in development, and some are part of the long-term vision. Share ideas and report problems through What’s New.'],
  ['You’re part of APX', 'This is APX. And you’re part of it.', 'Your introduction is complete. Take a look around and help shape what comes next.'],
] as const

const gameOptions = ['Apex Legends', 'Counter-Strike 2', 'Fortnite', 'Roblox', 'Overwatch 2', 'Rainbow Six Siege X', 'Rocket League', 'VALORANT', 'Call of Duty']
const platformOptions = ['PC', 'PlayStation', 'Xbox', 'Nintendo Switch', 'Mobile']
const interestOptions = ['Competitive', 'Casual', 'Playing with friends', 'Finding teammates', 'Creating content', 'Gaming communities']
const gameIds: Record<string, string> = { 'Apex Legends': 'apex', 'Counter-Strike 2': 'cs2', Fortnite: 'fortnite', Roblox: 'roblox', 'Overwatch 2': 'overwatch2', 'Rainbow Six Siege X': 'siege', 'Rocket League': 'rocket_league', VALORANT: 'valorant', 'Call of Duty': 'call_of_duty' }
const defaults = { theme: 'system', accent: '#c1122f', background: 'apx', motion: 'system', contrast: 'standard', textSize: 'default', density: 'balanced', notificationSound: true, appearOffline: false }
const accentChoices = [['APX Crimson', '#c1122f'], ['Blue', '#3b82f6'], ['Purple', '#a855f7'], ['Green', '#22c55e'], ['Orange', '#f97316'], ['Pink', '#ec4899']] as const
const backgrounds = [['APX Crimson', 'linear-gradient(140deg,#4a101c,#141414)'], ['Graphite', 'linear-gradient(140deg,#343434,#101010)'], ['Midnight', 'linear-gradient(140deg,#101d35,#080b13)'], ['Abstract', 'radial-gradient(at 80% 20%,#48213f,#111 70%)'], ['Futuristic', 'linear-gradient(130deg,#183044,#14141b 55%,#3b1b2d)'], ['Minimal', 'linear-gradient(140deg,#202020,#111)']] as const

export function OnboardingPage({ onComplete }: { onComplete: () => void }) {
  const { user, profile, refreshProfile } = useAuth()
  const { notificationSoundEnabled, setNotificationSoundEnabled } = useAppState()
  const location = useLocation()
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  const [referral, setReferral] = useState(new URLSearchParams(window.location.search).get('ref') ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)
  const [preferences, setPreferences] = useState(defaults)

  useEffect(() => {
    if (!user || !supabase) return
    void supabase.from('apx_presence_preferences').select('appear_offline').eq('user_id', user.id).maybeSingle().then(({ data }) => {
      if (data) setPreferences((current) => ({ ...current, appearOffline: data.appear_offline }))
    })
    if (new URLSearchParams(location.search).has('replay')) return
    void supabase.from('apx_onboarding_state').select('current_step,answers').eq('user_id', user.id).maybeSingle().then(({ data }) => {
      if (data) {
        const savedAnswers = (data.answers as Record<string, unknown>) ?? {}
        setStep(Math.min(11, data.current_step))
        setAnswers(savedAnswers as Record<string, string[]>)
        if (typeof savedAnswers.reduced_motion === 'boolean') setReducedMotion(savedAnswers.reduced_motion)
        setPreferences({ ...defaults, ...(savedAnswers.preferences as Partial<typeof defaults> ?? {}) })
      }
    })
  }, [location.search, user])

  async function persist(nextStep: number, nextAnswers = answers, complete = false) {
    if (!user || !supabase) { setStep(nextStep); if (complete) onComplete(); return }
    setSaving(true); setError('')
    // Persist the checkpoint first so the next step appears promptly. Profile
    // and preference writes then run together instead of serializing the UI.
    const savedPreferences = { ...preferences, notificationSound: notificationSoundEnabled }
    const [stateResult, presenceResult] = await Promise.all([
      supabase.from('apx_onboarding_state').upsert({ user_id: user.id, current_step: nextStep, answers: { ...nextAnswers, referral_code: referral.trim() || null, reduced_motion: reducedMotion, preferences: savedPreferences }, ...(complete ? { completed_at: new Date().toISOString(), status: 'tour_in_progress' } : {}) }),
      step === 7 ? supabase.from('apx_presence_preferences').update({ appear_offline: preferences.appearOffline }).eq('user_id', user.id) : Promise.resolve({ error: null }),
    ])
    if (stateResult.error || presenceResult.error) { setSaving(false); setError('We couldn’t save your preferences. Check your connection and try again.'); return }
    setStep(nextStep)
    setSaving(false)
    if (complete) onComplete()
    if (step === 7) setNotificationSoundEnabled(notificationSoundEnabled)

    const sideEffects: Promise<unknown>[] = []
    if (step === 3 && displayName.trim() && displayName.trim() !== profile?.display_name) {
      sideEffects.push((async () => { const result = await supabase.from('profiles').update({ display_name: displayName.trim() }).eq('id', user.id); if (!result.error) await refreshProfile() })())
    }
    if (step === 4 && nextAnswers.games?.length) {
      sideEffects.push((async () => {
        const selectedIds = nextAnswers.games.map((game) => gameIds[game]).filter(Boolean)
        const { data: existingGames, error: gamesError } = await supabase.from('profile_games').select('game_id').eq('user_id', user.id)
        if (!gamesError) await Promise.all(selectedIds.filter((id) => !existingGames?.some((row) => row.game_id === id)).map((id) => addProfileGame(user.id, id as import('../types/index.ts').GameId, false).catch(() => undefined)))
      })())
    }
    void Promise.allSettled(sideEffects)
  }

  function toggle(key: string, value: string) {
    setAnswers((current) => ({ ...current, [key]: current[key]?.includes(value) ? current[key].filter((item) => item !== value) : [...(current[key] ?? []), value] }))
  }

  const [title, kicker, description] = steps[step]
  return <main className="grid min-h-dvh place-items-center overflow-y-auto bg-background px-4 py-8 text-ink">
    <section key={step} className="apx-page-enter motion-reduce:animate-none w-full max-w-3xl">
      <header className="mb-6 flex items-center justify-between gap-4"><Logo className="w-28"/><button className="text-sm text-muted hover:text-ink" onClick={() => void persist(11, answers, true)}>Skip introduction</button></header>
      <div className={`${card} overflow-hidden p-5 sm:p-9`}>
        <div className="mb-8"><p className="text-xs font-semibold uppercase tracking-[.2em] text-accent-soft">Step {step + 1} of {steps.length}</p><div className="mt-3 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div></div>
        <p className="text-sm font-medium text-muted">{kicker}</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1><p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{description}</p>
        {step === 1 ? <div className="mt-6 grid gap-3 sm:grid-cols-3">{[
          ['Available now', 'Friends, Messages, Teams, profiles, releases, and feedback.'],
          ['In development', 'Communities, gameplay analysis, clips, and APX Intel are still taking shape.'],
          ['Long-term vision', 'Arena, Studio, and Desktop are future parts of the APX ecosystem.'],
        ].map(([label, detail]) => <div key={label} className={`${card} p-3`}><p className="text-xs font-semibold text-accent-soft">{label}</p><p className="mt-2 text-xs leading-5 text-muted">{detail}</p></div>)}</div> : null}
        {step === 2 ? <label className="mt-6 block max-w-sm text-sm">Referral code (optional)<input value={referral} onChange={(event) => setReferral(event.target.value)} className="mt-2 w-full rounded-lg border border-line bg-background px-3 py-2 outline-none focus:border-accent" placeholder="Enter a code" /></label> : null}
        {step === 3 ? <label className="mt-6 block max-w-sm text-sm">Display name<input value={displayName} maxLength={50} onChange={(event) => setDisplayName(event.target.value)} className="mt-2 w-full rounded-lg border border-line bg-background px-3 py-2 outline-none focus:border-accent" /></label> : null}
        {step === 7 ? <div className="mt-6 max-h-[48vh] space-y-4 overflow-y-auto pr-1 sm:max-h-[55vh]">
          <section className={`${card} p-4`}><h2 className="text-sm font-semibold">Appearance</h2>
            <PreferenceChoice label="Theme" value={preferences.theme} options={['system','dark','light']} onChange={(value) => setPreferences((p) => ({...p,theme:value}))}/>
            <p className="mt-3 text-xs text-muted">Accent color</p><div className="mt-2 flex flex-wrap gap-2">{accentChoices.map(([label,color])=><button key={label} type="button" aria-label={label} aria-pressed={preferences.accent===color} onClick={()=>setPreferences((p)=>({...p,accent:color}))} className={`h-8 w-8 rounded-full border-2 ${preferences.accent===color?'border-white ring-2 ring-white/30':'border-white/15'}`} style={{backgroundColor:color}}/>)}<label className="flex h-8 items-center gap-2 rounded-full border border-line px-3 text-xs text-muted">Custom<input type="color" aria-label="Custom accent color" value={preferences.accent} onChange={(e)=>setPreferences((p)=>({...p,accent:e.target.value}))} className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0"/></label></div>
            <p className="mt-3 text-xs text-muted">Background</p><div className="mt-2 grid grid-cols-3 gap-2">{backgrounds.map(([label,preview])=><button type="button" key={label} aria-pressed={preferences.background===label.toLowerCase().split(' ')[0]} onClick={()=>setPreferences((p)=>({...p,background:label==='APX Crimson'?'apx':label.toLowerCase()}))} className={`rounded-lg border p-1 text-left text-[10px] ${preferences.background===(label==='APX Crimson'?'apx':label.toLowerCase())?'border-accent':'border-line'}`}><span className="mb-1 block h-9 rounded" style={{background:preview}}/>{label}</button>)}</div>
            <div className="mt-4 rounded-lg border border-line p-3" style={{background:backgrounds.find(([name])=>(name==='APX Crimson'?'apx':name.toLowerCase())===preferences.background)?.[1], color:preferences.theme==='light'?'#171717':'#f5f5f5'}}><span className="text-[10px] uppercase tracking-wider">Live preview</span><div className="mt-2 flex items-center justify-between rounded-md bg-black/25 p-2"><span className="text-xs">Your APX space</span><span className="rounded-full px-2 py-1 text-[10px] text-white" style={{background:preferences.accent}}>Accent</span></div></div>
          </section>
          <section className={`${card} p-4`}><h2 className="text-sm font-semibold">Accessibility</h2><PreferenceChoice label="Motion" value={preferences.motion} options={['system','full','reduced','off']} onChange={(value)=>{setPreferences((p)=>({...p,motion:value}));setReducedMotion(value==='reduced'||value==='off')}}/><PreferenceChoice label="Contrast" value={preferences.contrast} options={['standard','high']} onChange={(value)=>setPreferences((p)=>({...p,contrast:value}))}/><PreferenceChoice label="Text size" value={preferences.textSize} options={['small','default','large']} onChange={(value)=>setPreferences((p)=>({...p,textSize:value}))}/></section>
          <section className={`${card} p-4`}><h2 className="text-sm font-semibold">Sound & spacing</h2><PreferenceChoice label="Interface density" value={preferences.density} options={['comfortable','balanced','compact']} onChange={(value)=>setPreferences((p)=>({...p,density:value}))}/><label className="mt-3 flex items-center justify-between gap-3 text-sm"><span>Notification sounds</span><input type="checkbox" checked={notificationSoundEnabled} onChange={(e)=>setNotificationSoundEnabled(e.target.checked)} className="h-4 w-4 accent-accent"/></label><button type="button" className="mt-2 inline-flex items-center gap-2 text-xs text-accent-soft" disabled={!notificationSoundEnabled} onClick={playNotificationPing}><Volume2 size={14}/>Preview notification sound</button><p className="mt-1 text-xs text-muted">Separate interface sound effects are not supported yet.</p></section>
          <section className={`${card} p-4`}><h2 className="text-sm font-semibold">Privacy & presence</h2><label className="mt-3 flex items-start gap-3 text-sm"><input type="checkbox" checked={preferences.appearOffline} onChange={(e)=>setPreferences((p)=>({...p,appearOffline:e.target.checked}))} className="mt-1 h-4 w-4 accent-accent"/><span>Appear Offline<span className="mt-1 block text-xs leading-5 text-muted">Hide your presence and game activity from other players. APX still works normally.</span></span></label><p className="mt-3 text-xs leading-5 text-muted">Friend request restrictions, custom message permissions, and username discovery controls aren’t supported yet. Your current account protections remain in place.</p></section>
        </div> : null}
        {[4, 5, 6].includes(step) ? <div className="mt-6 flex flex-wrap gap-2">{(step === 4 ? gameOptions : step === 5 ? platformOptions : interestOptions).map((option) => { const key = step === 4 ? 'games' : step === 5 ? 'platforms' : 'interests'; const selected = answers[key]?.includes(option); return <button key={option} onClick={() => toggle(key, option)} aria-pressed={selected} className={`rounded-full border px-3 py-2 text-sm transition ${selected ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted hover:bg-white/5'}`}>{selected ? <Check size={14} className="mr-1 inline" /> : null}{option}</button> })}</div> : null}
        {[3, 9].includes(step) ? <div className="mt-6 grid gap-3 sm:grid-cols-2"><div className={`${card} p-4`}><Users className="text-accent-soft"/><p className="mt-3 font-medium">{profile?.display_name ?? 'Your APX profile'}</p><p className="text-sm text-muted">@{profile?.username}</p>{step === 9 ? <button type="button" className={`${secondaryButton} mt-4 px-3 py-1.5 text-xs`} onClick={async () => { if (!profile) return; await navigator.clipboard.writeText(`${window.location.origin}/app/players/${profile.username}`); setCopiedLink(true) }}><Link2 size={14}/>{copiedLink ? 'Profile link copied' : 'Copy profile link'}</button> : null}</div><div className={`${card} p-4`}><Gamepad2 className="text-accent-soft"/><p className="mt-3 font-medium">Friends</p><p className="text-sm text-muted">Find players and choose who you connect with.</p></div></div> : null}
        {error ? <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p> : null}
        <footer className="mt-10 flex items-center justify-between border-t border-line pt-5"><button disabled={step === 0 || saving} className={secondaryButton} onClick={() => void persist(Math.max(0, step - 1))}><ArrowLeft size={15}/>Back</button><button disabled={saving} className={primaryButton} onClick={() => void persist(step === 11 ? 11 : step + 1, answers, step === 11)}>{step === 11 ? 'Enter APX' : 'Continue'}<ArrowRight size={15}/></button></footer>
      </div>
      <p className="mt-4 text-center text-xs text-muted">Welcome, {profile?.display_name ?? 'player'}.</p>
    </section>
  </main>
}

function PreferenceChoice({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  const labels: Record<string, string> = { system: 'Follow system', dark: 'Dark', light: 'Light', full: 'Full motion', reduced: 'Reduced', off: 'Motion off', standard: 'Standard', high: 'High', small: 'Small', default: 'Default', comfortable: 'Comfortable', balanced: 'Balanced', compact: 'Compact' }
  return <div className="mt-3"><p className="text-xs text-muted">{label}</p><div className="mt-1 flex flex-wrap gap-1.5">{options.map((option) => <button key={option} type="button" aria-pressed={value===option} onClick={()=>onChange(option)} className={`rounded-full border px-2.5 py-1.5 text-xs transition-colors motion-reduce:transition-none ${value===option?'border-accent bg-accent/15 text-ink':'border-line text-muted hover:text-ink'}`}>{labels[option] ?? option}</button>)}</div></div>
}
