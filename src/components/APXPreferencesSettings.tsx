import { useEffect, useState } from 'react'
import { Check, Volume2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext.tsx'
import { useAppState } from '../context/AppState.tsx'
import { applyAPXPreferences, type APXPreferences } from '../lib/preferences.ts'
import { supabase } from '../lib/supabase.ts'
import { card, primaryButton } from '../styles/ui.ts'
import { WorkspaceNavigationSettings } from './WorkspaceNavigationSettings.tsx'

const defaults: Required<APXPreferences> = { theme:'system', accent:'#c1122f', background:'apx', motion:'system', contrast:'standard', textSize:'default', density:'balanced', outlineColor:'off', notificationSound:true, appearOffline:false }
const accents = [['Crimson','#c1122f'],['Blue','#3b82f6'],['Purple','#a855f7'],['Green','#22c55e'],['Orange','#f97316'],['Pink','#ec4899']] as const
const outlineColors = [['Crimson','#c1122f'],['Blue','#3b82f6'],['Green','#22c55e'],['Purple','#a855f7'],['Orange','#f97316'],['White','#ffffff']] as const
const backgrounds = [['APX','apx'],['Graphite','graphite'],['Midnight','midnight'],['Abstract','abstract'],['Futuristic','futuristic'],['Minimal','minimal']] as const
export function APXPreferencesSettings() {
  const { user } = useAuth()
  const { notificationSoundEnabled, setNotificationSoundEnabled } = useAppState()
  const [prefs, setPrefs] = useState(defaults)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    if (!user || !supabase) return
    void Promise.all([
      supabase.from('apx_onboarding_state').select('answers').eq('user_id', user.id).maybeSingle(),
      supabase.from('apx_presence_preferences').select('appear_offline').eq('user_id', user.id).maybeSingle(),
    ]).then(([{ data }, { data: presence }]) => {
      if (!active) return
      const saved = (data?.answers as Record<string, unknown>) ?? {}
      const storedPreferences = (saved.preferences as APXPreferences | undefined) ?? {}
      setAnswers(saved)
      setPrefs({ ...defaults, ...storedPreferences, appearOffline: presence?.appear_offline ?? storedPreferences.appearOffline ?? false, notificationSound: notificationSoundEnabled })
      setLoading(false)
    })
    return () => { active = false }
  }, [notificationSoundEnabled, user])

  function update<K extends keyof APXPreferences>(key: K, value: NonNullable<APXPreferences[K]>) {
    setPrefs((current) => ({ ...current, [key]: value }))
    setMessage('')
  }

  async function save() {
    if (!user || !supabase) return
    setSaving(true); setMessage('')
    const next = { ...prefs, notificationSound: notificationSoundEnabled }
    const [stateResult, presenceResult] = await Promise.all([
      supabase.from('apx_onboarding_state').upsert({ user_id:user.id, current_step:11, answers:{ ...answers, preferences:next } }),
      supabase.from('apx_presence_preferences').update({ appear_offline:prefs.appearOffline }).eq('user_id',user.id),
    ])
    setSaving(false)
    if (stateResult.error || presenceResult.error) { setMessage('Could not save all preferences. Check your connection and try again.'); return }
    setAnswers((current) => ({ ...current, preferences:next }))
    applyAPXPreferences(next, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
    setNotificationSoundEnabled(notificationSoundEnabled)
    setMessage('Your APX preferences are saved.')
  }

  return <section className={`${card} mb-4 p-5 sm:p-6`}>
    <h2 className="text-base font-semibold">Appearance</h2><p className="mt-1 text-sm text-muted">Personalize the way APX looks and feels.</p>
    <WorkspaceNavigationSettings />
    {loading ? <p role="status" className="mt-4 text-sm text-muted">Loading preferences…</p> : <div className="mt-5 space-y-5">
      <div><p className="text-sm font-medium">Theme</p><Choice value={prefs.theme} options={['system','dark','light']} labels={['Follow System','Dark','Light']} onChange={(v)=>update('theme',v)}/></div>
      <div><p className="text-sm font-medium">Accent color</p><div className="mt-2 flex flex-wrap gap-2">{accents.map(([label,color])=><button type="button" key={label} title={label} aria-label={label} aria-pressed={prefs.accent===color} onClick={()=>update('accent',color)} className={`grid h-8 w-8 place-items-center rounded-full border-2 ${prefs.accent===color?'border-ink':'border-transparent'}`} style={{backgroundColor:color}}>{prefs.accent===color?<Check size={14} className="text-white"/>:null}</button>)}<label className="flex items-center gap-2 rounded-full border border-line px-3 text-xs text-muted">Custom<input type="color" value={prefs.accent} aria-label="Custom accent color" onChange={(e)=>update('accent',e.target.value)} className="h-6 w-6 border-0 bg-transparent p-0"/></label></div></div>
      <div><p className="text-sm font-medium">Background</p><div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">{backgrounds.map(([name,id])=><button type="button" key={id} aria-pressed={prefs.background===id} onClick={()=>update('background',id)} className={`rounded-lg border p-1 text-xs ${prefs.background===id?'border-accent':'border-line'}`}><span className={`apx-bg-thumb apx-bg-${id} mb-1 block h-9 rounded`}/>{name}</button>)}</div></div>
      <div className="grid gap-4 sm:grid-cols-2"><div><p className="text-sm font-medium">Motion</p><Choice value={prefs.motion} options={['system','full','reduced','off']} labels={['Follow System','Full Motion','Reduced Motion','Motion Off']} onChange={(v)=>update('motion',v)}/></div><div><p className="text-sm font-medium">Text size</p><Choice value={prefs.textSize} options={['small','default','large']} labels={['Small','Default','Large']} onChange={(v)=>update('textSize',v)}/></div><div><p className="text-sm font-medium">Contrast</p><Choice value={prefs.contrast} options={['standard','high']} labels={['Standard','High']} onChange={(v)=>update('contrast',v)}/></div><div><p className="text-sm font-medium">Interface density</p><Choice value={prefs.density} options={['comfortable','balanced','compact']} labels={['Comfortable','Balanced','Compact']} onChange={(v)=>update('density',v)}/></div></div>
      <div><p className="text-sm font-medium">Interface outlines</p><p className="mt-1 text-xs leading-5 text-muted">Outline navigation tabs and interactive controls with your chosen color.</p><div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" aria-pressed={prefs.outlineColor==='off'} onClick={()=>update('outlineColor','off')} className={`rounded-full border px-3 py-1.5 text-xs ${prefs.outlineColor==='off'?'border-accent bg-accent/15':'border-line text-muted'}`}>Off</button>{outlineColors.map(([name,color])=><button type="button" key={name} title={name} aria-label={`${name} interface outline`} aria-pressed={prefs.outlineColor===color} onClick={()=>update('outlineColor',color)} className={`grid h-8 w-8 place-items-center rounded-full border-2 ${prefs.outlineColor===color?'border-ink ring-2 ring-white/30':'border-white/15'}`} style={{backgroundColor:color}}>{prefs.outlineColor===color?<Check size={14} className={color==='#ffffff'?'text-black':'text-white'}/>:null}</button>)}<label className="flex items-center gap-2 rounded-full border border-line px-3 text-xs text-muted">Custom<input type="color" aria-label="Custom interface outline color" value={prefs.outlineColor==='off'?'#c1122f':prefs.outlineColor} onChange={(e)=>update('outlineColor',e.target.value)} className="h-6 w-6 border-0 bg-transparent p-0"/></label></div><div className="mt-3 flex gap-2"><span className="rounded-lg border px-3 py-2 text-xs" style={prefs.outlineColor==='off'?undefined:{outline:`1px solid ${prefs.outlineColor}`,outlineOffset:'1px'}}>Home tab</span><span className="rounded-lg border px-3 py-2 text-xs" style={prefs.outlineColor==='off'?undefined:{outline:`1px solid ${prefs.outlineColor}`,outlineOffset:'1px'}}>Messages</span></div></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="flex items-start gap-3 rounded-lg border border-line p-3 text-sm"><input type="checkbox" checked={prefs.appearOffline} onChange={(e)=>update('appearOffline',e.target.checked)} className="mt-1 accent-accent"/><span>Appear Offline<span className="mt-1 block text-xs leading-5 text-muted">Hide your presence and game activity from other players.</span></span></label><label className="flex items-start gap-3 rounded-lg border border-line p-3 text-sm"><input type="checkbox" checked={notificationSoundEnabled} onChange={(e)=>setNotificationSoundEnabled(e.target.checked)} className="mt-1 accent-accent"/><span>Notification sound<span className="mt-1 block text-xs leading-5 text-muted"><Volume2 size={13} className="mr-1 inline"/>Uses APX notification audio.</span></span></label></div>
      <div className="flex flex-wrap items-center gap-3"><button type="button" className={primaryButton} onClick={()=>void save()} disabled={saving}>{saving?'Saving…':'Save preferences'}</button>{message?<p role="status" className="text-sm text-muted">{message}</p>:null}</div>
      <p className="text-xs leading-5 text-muted">Friend request rules, direct-message permissions, and username discovery settings aren’t available yet. They are not changed here.</p>
    </div>}
  </section>
}

function Choice({value,options,labels,onChange}:{value:string;options:string[];labels:string[];onChange:(value:never)=>void}) {
  return <div className="mt-2 flex flex-wrap gap-1.5">{options.map((option,index)=><button type="button" key={option} aria-pressed={value===option} onClick={()=>onChange(option as never)} className={`rounded-full border px-2.5 py-1.5 text-xs transition motion-reduce:transition-none ${value===option?'border-accent bg-accent/15 text-ink':'border-line text-muted hover:text-ink'}`}>{labels[index]}</button>)}</div>
}
