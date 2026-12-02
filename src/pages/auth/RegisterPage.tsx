import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, ImagePlus, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Logo } from '../../components/Logo.tsx'
import { checkUsernameAvailability } from '../../services/auth.ts'
import { games } from '../../data/library.ts'
import { field, primaryButton, secondaryButton } from '../../styles/ui.ts'
import { normalizeUsername, validateUsername } from '../../lib/username.ts'
import { supabase } from '../../lib/supabase.ts'
import { savePendingSignupMedia, uploadPendingSignupMedia } from '../../lib/signupMedia.ts'

const welcomeMessages = [
  "Welcome to APX. Let's get started.", 'Your next chapter starts here.', 'Ready to find your people?',
  "Let's build your gaming space.", 'Good games start with good people.', 'Welcome aboard. Make yourself at home.',
  'Your game. Your people. Your APX.', "There's a place for you here.",
]
const identities = ['Competitive', 'Casual', 'Creator', 'Social', 'Enthusiast', 'Team player']
const totalSteps = 10
const usernameYearSuffix = String(new Date().getFullYear()).slice(-2)

export function RegisterPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [welcome] = useState(() => {
    try {
      const saved = sessionStorage.getItem('apx-signup-welcome')
      if (saved) return `${saved.charAt(0).toUpperCase()}${saved.slice(1)}`
      const message = welcomeMessages[Math.floor(Math.random() * welcomeMessages.length)]
      sessionStorage.setItem('apx-signup-welcome', message)
      return message
    } catch { return welcomeMessages[0] }
  })
  const [displayName, setDisplayName] = useState('')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [bannerPreview, setBannerPreview] = useState<string | null>(null)
  const [preferredName, setPreferredName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [month, setMonth] = useState('')
  const [day, setDay] = useState('')
  const [gamesQuery, setGamesQuery] = useState('')
  const [selectedGames, setSelectedGames] = useState<string[]>([])
  const [selectedIdentity, setSelectedIdentity] = useState<string[]>([])
  const [accent, setAccent] = useState('#c1122f')
  const [background, setBackground] = useState('apx')
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [availability, setAvailability] = useState<'idle'|'checking'|'available'|'taken'|'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [mediaWarning, setMediaWarning] = useState<string | null>(null)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [showSignupReveal, setShowSignupReveal] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const normalizedUsername = normalizeUsername(username)
  const usernameError = username ? validateUsername(username) : null
  const filteredGames = useMemo(() => games.filter((game) => game.name.toLowerCase().includes(gamesQuery.toLowerCase())), [gamesQuery])
  const passwordScore = [password.length >= 8, /[a-z]/i.test(password), /[0-9]/.test(password), /[^a-z0-9]/i.test(password)].filter(Boolean).length

  useEffect(() => {
    if (!avatarFile) { setAvatarPreview(null); return }
    const preview = URL.createObjectURL(avatarFile)
    setAvatarPreview(preview)
    return () => URL.revokeObjectURL(preview)
  }, [avatarFile])

  useEffect(() => {
    if (!bannerFile) { setBannerPreview(null); return }
    const preview = URL.createObjectURL(bannerFile)
    setBannerPreview(preview)
    return () => URL.revokeObjectURL(preview)
  }, [bannerFile])

  useEffect(() => {
    if (step !== 2 || !username || usernameError) return
    let active = true
    const timer = window.setTimeout(() => { setAvailability('checking'); void checkUsernameAvailability(normalizedUsername).then((result) => { if (active) setAvailability(result.status) }) }, 350)
    return () => { active = false; window.clearTimeout(timer) }
  }, [normalizedUsername, step, username, usernameError])

  function validateCurrent() {
    if (step === 1 && !preferredName.trim()) return 'Tell us what to call you.'
    if (step === 2) return usernameError ?? (availability === 'taken' ? 'That username is already taken.' : availability === 'error' ? 'Username availability could not be checked.' : availability === 'checking' ? 'Wait for the username check to finish.' : availability === 'available' ? null : 'Choose a username to check availability.')
    if (step === 3 && !displayName.trim()) return 'Choose the name your friends will see.'
    if (step === 3 && displayName.trim().length > 50) return 'Display names can be up to 50 characters.'
    if (step === 4) {
      const m = Number(month), d = Number(day)
      if (!m || !d || m < 1 || m > 12 || d < 1 || d > 31) return 'Enter a month and day.'
      const test = new Date(2000, m - 1, d)
      if (test.getMonth() !== m - 1 || test.getDate() !== d) return 'That is not a calendar date.'
    }
    if (step === 5 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.'
    if (step === 6) {
      if (password.length < 8 || !/[a-z]/i.test(password) || !/[0-9]/.test(password)) return 'Use at least 8 characters with a letter and a number.'
      if (password !== passwordConfirmation) return 'Those passwords do not match yet.'
    }
    return null
  }

  async function createAccount() {
    setError(null)
    setMediaWarning(null)
    if (!supabase) { setError('APX is not connected right now. Please try again later.'); return }
    setSubmitting(true)
    try {
      const usernameCheck = await checkUsernameAvailability(normalizedUsername)
      if (usernameCheck.status !== 'available') {
        setAvailability(usernameCheck.status)
        setStep(2)
        setError(usernameCheck.status === 'taken' ? 'That username was just claimed. Choose another.' : 'We couldn’t verify that username. Please try again.')
        return
      }
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: { data: {
          display_name: displayName.trim(), preferred_name: preferredName.trim(), username: normalizedUsername,
          birthday_month: Number(month), birthday_day: Number(day), phone: phone.trim() || null,
          signup_games: selectedGames, player_identities: selectedIdentity,
          apx_preferences: { accent, background, motion: reducedMotion ? 'reduced' : 'system' },
        }, emailRedirectTo: `${window.location.origin}/auth/callback` },
      })
      if (signUpError) {
        const message = signUpError.message.toLowerCase()
        const duplicateUsername = /username|duplicate|unique/.test(message)
        if (import.meta.env.DEV) console.error('APX signup request failed', { code:signUpError.code, status:signUpError.status })
        setError(duplicateUsername
          ? 'That APX username was just claimed. Choose another one.'
          : /already registered|already exists/.test(message)
            ? 'An account already uses that email. Sign in instead.'
            : /database error|unexpected_failure|saving new user/.test(message) || (signUpError.status ?? 0) >= 500
              ? 'APX could not finish setting up your account. Your details are still here. Please try again in a moment.'
              : /fetch|network|timeout|connection/.test(message)
                ? 'We couldn’t reach APX. Check your connection and try again.'
                : 'We could not create your account. Check your details and try again.')
        return
      }
      if (data.user && (avatarFile || bannerFile)) {
        try {
          await savePendingSignupMedia(data.user.id, avatarFile, bannerFile)
          if (data.session) void uploadPendingSignupMedia(data.user.id).catch(() => undefined)
        } catch {
          setMediaWarning('Your account was created, but we could not keep those images on this device. You can add them later from your profile.')
        }
      }
      setPassword(''); setPasswordConfirmation('')
      try { sessionStorage.removeItem('apx-signup-welcome') } catch { /* optional */ }
      setShowSignupReveal(true)
      if (!data.session) setSubmittedEmail(email.trim())
    } catch {
      setError('We couldn’t reach APX. Your details are still here. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  function continueStep() {
    setError(null)
    const validation = validateCurrent()
    if (validation) { setError(validation); return }
    if (step === totalSteps - 1) { void createAccount(); return }
    setStep((current) => Math.min(totalSteps - 1, current + 1))
  }

  function toggleItem(current: string[], value: string, setter: (value: string[]) => void) {
    setter(current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
  }

  const progress = step === 0 ? 0 : Math.round((step / (totalSteps - 1)) * 100)
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-x-hidden overflow-y-auto bg-background px-4 py-8 text-ink">
      <div aria-hidden="true" className={`apx-signup-ambient pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-700 motion-reduce:transition-none ${step >= 1 ? 'opacity-100' : 'opacity-50'} ${reducedMotion?'apx-signup-static':''}`} style={{backgroundImage:background==='apx'?'radial-gradient(ellipse at 75% 15%,rgba(193,18,47,.18),transparent 55%)':background==='midnight'?'radial-gradient(ellipse at 75% 15%,rgba(35,75,145,.2),transparent 55%)':'radial-gradient(ellipse at 75% 15%,rgba(150,150,150,.12),transparent 55%)'}}><span className="apx-signup-orb apx-signup-orb-one" style={{background:`radial-gradient(circle,${accent}3b 0%,${accent}14 34%,transparent 70%)`}}/><span className="apx-signup-orb apx-signup-orb-two" style={{background:background==='midnight'?'radial-gradient(circle,rgba(59,130,246,.2),transparent 70%)':'radial-gradient(circle,rgba(255,255,255,.09),transparent 70%)'}}/></div>
      <div className={`relative z-10 grid w-full gap-5 ${step<=1?'max-w-xl lg:grid-cols-1':'max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(340px,.85fr)]'}`}>
        <section key={step} className={`w-full max-w-xl justify-self-center rounded-2xl border border-white/10 bg-[#171719]/95 p-5 shadow-2xl backdrop-blur-xl sm:p-8 ${reducedMotion?'apx-signup-static':step===0?'apx-signup-welcome-enter':step===1?'apx-signup-step-enter-left':'apx-signup-step-enter'}`}>
          <header className="mb-6 flex items-center justify-between"><Logo className="w-24"/>{step>0?<span className="text-xs text-muted">{step} of {totalSteps-1}</span>:null}</header>
          {step>0?<div className="mb-7 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" style={{width:`${progress}%`,background:accent}}/></div>:null}
          {submittedEmail ? <div className="space-y-4"><p className="text-xs font-semibold uppercase tracking-[.18em] text-accent-soft">Almost there</p><h1 className="text-3xl font-semibold">check your email.</h1><p className="text-sm leading-6 text-muted">We sent a verification link to <strong className="text-ink">{submittedEmail}</strong>. Open it to finish creating your account and continue to APX.</p><Link className={`${primaryButton} w-full`} to="/login">Go to sign in</Link></div> : <form onSubmit={(event)=>{event.preventDefault();continueStep()}}>
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-accent-soft">{step===0?'BUILT BY GAMERS. FOR GAMERS.':`YOUR APX · ${String(step).padStart(2,'0')}`}</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{step===0?'Welcome to APX.':step===1?"What's your name?":step===2?'Pick a username and make it yours.':step===3?'What should we call you?':step===4?"When's your birthday?":step===5?'How can we reach you?':step===6?"Let's secure your account.":step===7?'What games do you play?':step===8?'What kind of player are you?':'Add your profile picture and banner.'}</h1>
            <p className="mt-2 text-sm leading-6 text-muted">{step===0?welcome:step===1?"Let's start with something simple.":step===2?'This is how people will find you on APX.':step===3?'This is the name your friends and community will see.':step===4?"We'd love to celebrate with you.":step===5?"Let's make sure you can always access your account.":step===6?"Your APX account deserves to stay yours.":step===7?"Let's make APX feel a little more like your world.":step===8?"There's no wrong answer. Choose what feels like you.":'Choose a picture and banner if you’d like, then set the look and motion that work for you.'}</p>
            <div className="mt-6 min-h-24">
              {step===1?<input autoFocus className={field} autoComplete="given-name" maxLength={50} placeholder="Your name" value={preferredName} onChange={(e)=>setPreferredName(e.target.value)}/> : null}
              {step===2?<><div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">@</span><input autoFocus className={`${field} pl-8`} autoComplete="username" maxLength={20} placeholder="username" value={username} onChange={(e)=>{setAvailability('idle');setUsername(e.target.value.toLowerCase())}}/></div><p aria-live="polite" className={`mt-2 text-xs ${availability==='available'?'text-emerald-400':availability==='taken'||availability==='error'?'text-rose-300':'text-muted'}`}>{usernameError??(availability==='checking'?'Checking availability…':availability==='available'?`@${normalizedUsername} is available`:availability==='taken'?`@${normalizedUsername} is already taken`:availability==='error'?'Availability check unavailable':'3–20 characters · letters, numbers, underscores')}</p>{availability==='taken'&&normalizedUsername?<div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-xs text-muted">Try one of these:</span>{[`${normalizedUsername.slice(0,16)}_gg`,`${normalizedUsername.slice(0,16)}_apx`,`${normalizedUsername.slice(0,18)}${usernameYearSuffix}`].map((suggestion)=><button type="button" key={suggestion} className="rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:border-accent hover:text-ink" onClick={()=>setUsername(suggestion)}>@{suggestion}</button>)}</div>:null}</>:null}
              {step===3?<><input autoFocus className={field} autoComplete="name" maxLength={50} placeholder="Display Name" value={displayName} onChange={(e)=>setDisplayName(e.target.value)}/><div className="mt-3 rounded-lg border border-line bg-white/[.03] p-3"><p className="text-[10px] uppercase tracking-wider text-muted">Profile preview</p><p className={`mt-2 text-sm font-medium ${displayName?'':'text-muted'}`}>{displayName||' '}</p><p className="text-xs text-muted">@{normalizedUsername||'username'}</p></div></>:null}
              {step===4?<><div className="grid grid-cols-2 gap-3"><label className="text-xs text-muted">Month<input className={`${field} mt-1`} inputMode="numeric" placeholder="MM" maxLength={2} value={month} onChange={(e)=>setMonth(e.target.value.replace(/\D/g,'').slice(0,2))}/></label><label className="text-xs text-muted">Day<input className={`${field} mt-1`} inputMode="numeric" placeholder="DD" maxLength={2} value={day} onChange={(e)=>setDay(e.target.value.replace(/\D/g,'').slice(0,2))}/></label></div><p className="mt-2 text-xs text-muted">Your birthday is private by default. You control what others can see.</p></>:null}
              {step===5?<><label className="block text-xs text-muted">Email address<input autoFocus className={`${field} mt-1`} type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e)=>setEmail(e.target.value)}/></label><label className="mt-4 block text-xs text-muted">Phone number <span className="text-subtle">(optional · not verified)</span><input className={`${field} mt-1`} type="tel" autoComplete="tel" placeholder="Phone number" value={phone} onChange={(e)=>setPhone(e.target.value)}/></label></>:null}
              {step===6?<><div className="relative"><input autoFocus className={`${field} pr-12`} type={showPassword?'text':'password'} autoComplete="new-password" placeholder="Password" value={password} onChange={(e)=>setPassword(e.target.value)}/><button type="button" aria-label={showPassword?'Hide password':'Show password'} onClick={()=>setShowPassword((v)=>!v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted">{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div><div className="mt-3 flex gap-1">{[1,2,3,4].map((i)=><span key={i} className={`h-1 flex-1 rounded-full ${passwordScore>=i?'bg-accent':'bg-white/10'}`}/>)}</div><p className="mt-2 text-xs text-muted">At least 8 characters, including a letter and a number.</p><input className={`${field} mt-4`} type="password" autoComplete="new-password" placeholder="Confirm password" value={passwordConfirmation} onChange={(e)=>setPasswordConfirmation(e.target.value)}/></>:null}
              {step===7?<><label className="relative block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"/><input className={`${field} pl-9`} placeholder="Search games" value={gamesQuery} onChange={(e)=>setGamesQuery(e.target.value)}/></label><div className="mt-3 grid max-h-48 grid-cols-2 gap-2 overflow-y-auto">{filteredGames.map((game)=><button type="button" key={game.id} aria-pressed={selectedGames.includes(game.id)} onClick={()=>toggleItem(selectedGames,game.id,setSelectedGames)} className={`rounded-lg border px-3 py-2 text-left text-xs ${selectedGames.includes(game.id)?'border-accent bg-accent/15':'border-line hover:bg-white/5'}`}>{selectedGames.includes(game.id)?<Check size={13} className="mr-1 inline text-accent-soft"/>:null}{game.name}</button>)}</div><button type="button" className="mt-2 text-xs text-muted underline" onClick={()=>setStep(8)}>Skip games</button></>:null}
              {step===8?<div className="flex flex-wrap gap-2">{identities.map((identity)=><button type="button" key={identity} aria-pressed={selectedIdentity.includes(identity)} onClick={()=>toggleItem(selectedIdentity,identity,setSelectedIdentity)} className={`rounded-full border px-3 py-2 text-sm ${selectedIdentity.includes(identity)?'border-accent bg-accent/15':'border-line hover:bg-white/5'}`}>{identity}</button>)}</div>:null}
              {step===9?<>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="rounded-xl border border-line bg-white/[.03] p-3 text-xs text-muted">
                    <span className="flex items-center gap-2 text-sm font-medium text-ink"><ImagePlus size={15}/>Profile picture <span className="text-[10px] font-normal text-subtle">Optional</span></span>
                    <span className="mt-2 flex items-center gap-3">
                      <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border border-line bg-background text-sm font-semibold text-muted">{avatarPreview?<img src={avatarPreview} alt="Profile picture preview" className="h-full w-full object-cover"/>:(displayName||'AP').slice(0,2).toUpperCase()}</span>
                      <input className="min-w-0 w-full text-[10px] file:mr-2 file:rounded-md file:border-0 file:bg-white/10 file:px-2 file:py-1.5 file:text-[10px] file:text-ink" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event)=>{const file=event.target.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024){setError('Choose a JPG, PNG, or WebP picture smaller than 5 MiB.');event.target.value='';return}setError(null);setAvatarFile(file)}}/>
                    </span>
                  </label>
                  <label className="rounded-xl border border-line bg-white/[.03] p-3 text-xs text-muted">
                    <span className="flex items-center gap-2 text-sm font-medium text-ink"><ImagePlus size={15}/>Profile banner <span className="text-[10px] font-normal text-subtle">Optional</span></span>
                    <span className="mt-2 block h-12 overflow-hidden rounded-lg border border-line bg-background">{bannerPreview?<img src={bannerPreview} alt="Profile banner preview" className="h-full w-full object-cover"/>:<span className="grid h-full place-items-center text-[10px] text-subtle">Choose a banner image</span>}</span>
                    <input className="mt-2 w-full text-[10px] file:mr-2 file:rounded-md file:border-0 file:bg-white/10 file:px-2 file:py-1.5 file:text-[10px] file:text-ink" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event)=>{const file=event.target.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024){setError('Choose a JPG, PNG, or WebP banner smaller than 8 MiB.');event.target.value='';return}setError(null);setBannerFile(file)}}/>
                  </label>
                </div>
                <p className="mt-4 text-xs text-muted">Accent color</p><div className="mt-2 flex gap-2">{['#c1122f','#3b82f6','#22c55e','#a855f7','#f97316'].map((color)=><button type="button" key={color} aria-label={`Select ${color}`} aria-pressed={accent===color} onClick={()=>setAccent(color)} className={`h-8 w-8 rounded-full border-2 ${accent===color?'border-white':'border-transparent'}`} style={{backgroundColor:color}}/>)}</div>
                <p className="mt-4 text-xs text-muted">Background</p><div className="mt-2 flex gap-2">{[['APX Crimson','apx'],['Graphite','graphite'],['Midnight','midnight']].map(([label,value])=><button type="button" key={value} aria-pressed={background===value} onClick={()=>setBackground(value)} className={`rounded-lg border px-3 py-2 text-xs ${background===value?'border-accent bg-accent/10':'border-line'}`}>{label}</button>)}</div>
                <label className="mt-4 flex items-start gap-3 text-xs"><input type="checkbox" checked={reducedMotion} onChange={(event)=>setReducedMotion(event.target.checked)} className="mt-0.5 accent-accent"/><span>Use reduced motion<span className="mt-1 block text-muted">Shorter transitions throughout APX.</span></span></label>
                <p className="mt-3 rounded-lg border border-line p-3 text-sm" style={{borderColor:accent}}>Preview · {displayName||'Your APX space'} <span className="text-xs text-muted">@{normalizedUsername||'username'}</span></p>
              </>:null}
            </div>
            {error?<p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>:null}
            <div className={`mt-7 flex items-center gap-3 ${step===0?'':'justify-between'}`}>{step>0?<button type="button" disabled={submitting} className={secondaryButton} onClick={()=>{setError(null);setStep((v)=>Math.max(0,v-1))}}><ArrowLeft size={15}/>Back</button>:null}{step===0?<button type="button" className={`${primaryButton} w-full justify-center`} onClick={()=>setStep(1)}>Let's go<ArrowRight size={15}/></button>:<button type="button" className={primaryButton} disabled={submitting} onClick={()=>{if(step===9) void createAccount();else continueStep()}}>{submitting?'Creating account…':step===9?'Create my APX account':'Continue'}<ArrowRight size={15}/></button>}</div>
            <p className="mt-5 text-center text-sm text-muted">Already have an account? <Link className="text-accent-soft hover:text-ink" to="/login">Sign in</Link></p>
          </form>}
        </section>
        {step>1?<aside aria-label="Live preview of your APX Home" className={`mx-auto w-full max-w-xl self-center overflow-hidden rounded-2xl border border-white/10 p-5 shadow-xl backdrop-blur-xl transition-all duration-700 motion-reduce:transition-none lg:mx-0 lg:max-w-none ${reducedMotion?'apx-signup-static':'apx-home-preview-enter'}`} style={{background:background==='apx'?'radial-gradient(ellipse at 80% 5%,rgba(193,18,47,.28),transparent 45%),#141416':background==='midnight'?'radial-gradient(ellipse at 80% 5%,rgba(59,130,246,.25),transparent 45%),#10131a':'linear-gradient(145deg,#292929,#141416)',borderColor:`${accent}55`}}>
          <div className="flex items-center justify-between"><Logo className="w-16"/><span className="text-[9px] uppercase tracking-wider text-muted">Home preview</span></div>
          {bannerPreview?<div className="mt-4 h-16 overflow-hidden rounded-lg border border-white/10"><img src={bannerPreview} alt="Profile banner preview" className="h-full w-full object-cover"/></div>:null}
          <p className="mt-6 text-xs text-muted">Welcome</p><div className="mt-2 rounded-xl border border-white/10 bg-black/20 p-4"><p className="text-[9px] font-semibold uppercase tracking-[.2em]" style={{color:accent}}>Your APX Home</p><div className="mt-3 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center overflow-hidden rounded-full text-sm font-semibold text-white" style={{background:accent}}>{avatarPreview?<img src={avatarPreview} alt="" className="h-full w-full object-cover"/>:(displayName||'AP').slice(0,2).toUpperCase()}</span><div><p className="text-sm font-medium">{displayName||'Display Name'}</p><p className="text-xs text-muted">@{normalizedUsername||'username'}</p></div></div><p className="mt-4 text-[10px] font-semibold uppercase tracking-wider text-muted">{selectedIdentity.includes('Competitive')?'Competitive focus':selectedIdentity.includes('Creator')?'Creator focus':selectedIdentity.includes('Team player')?'Team player focus':selectedIdentity.includes('Casual')?'Social & casual focus':'Your games'}</p><div className="mt-2 grid grid-cols-2 gap-2">{(selectedGames.length?games.filter((game)=>selectedGames.includes(game.id)).slice(0,4):games.slice(0,2)).map((game)=><div key={game.id} className="rounded-lg border border-white/10 bg-white/[.04] p-2.5 text-[10px]">{game.name}</div>)}</div><div className="mt-3 grid grid-cols-3 gap-2">{(selectedIdentity.includes('Competitive')?['Performance','Teams','Intel']:selectedIdentity.includes('Creator')?['Clips','Discover','Friends']:selectedIdentity.includes('Team player')?['Teams','Friends','Messages']:['Friends','Messages','Discover']).map((name)=><div key={name} className="rounded-md border border-white/10 p-2 text-center text-[9px] text-muted" style={{borderColor:`${accent}35`}}>{name}</div>)}</div></div>
        </aside>:null}
      </div>
      {showSignupReveal?<div className={`apx-reveal-backdrop fixed inset-0 z-[100] grid place-items-center bg-black/80 px-5 text-center backdrop-blur-sm ${reducedMotion?'apx-reveal-static':''}`} role="dialog" aria-modal="true" aria-labelledby="signup-reveal-title"><section className={`apx-reveal-content w-full max-w-lg rounded-2xl border border-white/10 bg-[#171719]/95 p-7 shadow-2xl sm:p-10 ${reducedMotion?'apx-reveal-static':''}`}><Logo className="mx-auto w-48"/><p className="mt-8 text-xs font-semibold uppercase tracking-[.22em] text-accent-soft">{submittedEmail?'One last step':'Built by gamers. For gamers.'}</p><h2 id="signup-reveal-title" className="mt-3 text-3xl font-semibold">{submittedEmail?'Check your email.':'Welcome to APX.'}</h2><p className="mt-3 text-sm leading-6 text-muted">{submittedEmail?`We sent a verification link to ${submittedEmail}. Open it to verify your email and continue to APX.`:'Your account is ready. Continue to your personalized introduction.'}</p>{mediaWarning?<p role="status" className="mt-3 text-xs text-amber-200">{mediaWarning}</p>:submittedEmail&&(avatarFile||bannerFile)?<p role="status" className="mt-3 text-xs text-muted">Your selected images are saved in this browser and will be added after you verify your email.</p>:null}{submittedEmail?<Link autoFocus className={`${primaryButton} mt-7`} to="/login">Go to sign in<ArrowRight size={15}/></Link>:<button autoFocus className={`${primaryButton} mt-7`} onClick={()=>navigate('/',{replace:true})}>Continue to APX<ArrowRight size={15}/></button>}</section></div>:null}
    </main>
  )
}
