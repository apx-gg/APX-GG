import {useEffect,useMemo,useState,type ReactNode} from 'react'
import {useAuth} from '../context/AuthContext.tsx'
import {useAppState} from '../context/AppState.tsx'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {desktopRecorder} from '../studio/desktopRecorder.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {supabase} from '../lib/supabase.ts'
import {card,secondaryButton} from '../styles/ui.ts'
import {briefing,due,eligible,rank,type Defaults,type Item,type Ranked,type Settings} from './personal.ts'
import type {Game} from './feed.ts'
type Props={games:Game[];following:string[];defaults:Defaults;p:Settings;last:string|null;game:string;category:string;search:string;filter:(id:string)=>void;render:(r:Ranked)=>ReactNode;refresh:()=>void}
const refs=(rows:Ranked[])=>rows.map(({a})=>({id:a.id,revision:a.revision}))
export function PersonalHome({games,following,defaults,p,last,game,category,search,filter,render,refresh}:Props){
 const {profile}=useAuth()
 const {notificationsEnabled}=useAppState()
 const policy=useResourcePolicy()
 const [pool,set]=useState<Item[]>()
 const [error,fail]=useState(''),[message,notice]=useState('')
 const [manual,show]=useState(false),[more,expand]=useState(12)
 const [open,toggle]=useState('')
 const [now]=useState(()=>new Date())
 useEffect(()=>{
  const controller=new AbortController()
  void (async()=>{
   try{
    const {data,error}=await supabase!.rpc('intel_personal_pool',{game:game||null}).abortSignal(controller.signal)
    if(error)throw error
    if(!controller.signal.aborted)set(data)
   }catch{if(!controller.signal.aborted)fail('Personalized updates are unavailable. Refresh to retry.')}
  })()
  return ()=>controller.abort()
 },[game])
 const rows=useMemo(()=>rank(pool??[],p,defaults,following,now.getTime()),[pool,p,defaults,following,now])
 const ready=due(p.frequency,last,now)&&(p.frequency!=='Manual'||manual)
 const digest=useMemo(()=>briefing(rows,last,now),[rows,last,now])
 const filtered=!!(game||category||search)
 const quiet=policy.game||!policy.optional||policy.profile==='Gaming Priority'||policy.profile==='Low Resource'||!notificationsEnabled
 useEffect(()=>{
  if(!pool||quiet||filtered||(p.mode==='Daily briefing only'&&p.hidden.includes('Daily briefing'))||p.delivery!=='In Intel with reminder'||p.mode==='Disabled'||document.hidden)return
  const c=new AbortController()
  const isBrief=p.mode==='Daily briefing only'
  void (async()=>{
   try{
    const {policy:overlay}=await desktopBridge.overlay.getSettings()
    const dnd=overlay.dnd==='on'&&(overlay.until===null||overlay.until>Date.now())||(overlay.whileRecording&&desktopRecorder.getRecordingState()!=='idle')
    const list=eligible(isBrief?(ready?digest:[]):rows,p.mode,{enabled:notificationsEnabled,game:policy.game,optional:policy.optional,dnd})
    if(!list.length||c.signal.aborted||document.hidden)return
    const {data,error}=await supabase!.rpc('intel_mark_seen',{items:refs(list),brief:false}).abortSignal(c.signal)
    if(!error&&data&&!c.signal.aborted&&!document.hidden)notice(isBrief?'Your briefing has new reviewed updates.':data+' new reviewed updates match your notice settings.')
   }catch{/* Optional reminders fail closed. */}
  })()
  return ()=>c.abort()
 },[pool,quiet,filtered,p,ready,digest,rows,notificationsEnabled,policy.game,policy.optional])
 const visible=rows.filter(({a})=>(!category||a.categories.includes(category))&&a.title.toLowerCase().includes(search.toLowerCase()))
 const spotlight=game||following.find(id=>p.games[id]?.tier==='Primary')||following.find(id=>p.games[id]?.tier==='Secondary')||following[0]
 const title=(id:string)=>games.find(g=>g.id===id)?.title??id
 const groups:Record<string,Ranked[]>={
  'Daily briefing':ready?digest:[],
  'Main game spotlight':visible.filter(r=>r.a.game_id===spotlight).slice(0,3),
  'Important updates':visible.filter(r=>r.important&&(r.live||r.event)).slice(0,5),
  'Recommended intelligence':visible.slice(0,more),
  'Recently published':visible.filter(r=>r.a.published).sort((x,y)=>Date.parse(y.a.published!)-Date.parse(x.a.published!)).slice(0,5),
  'Saved articles':visible.filter(r=>r.a.saved_at).sort((x,y)=>Date.parse(y.a.saved_at!)-Date.parse(x.a.saved_at!)).slice(0,5),
  'Continue reading':visible.filter(r=>r.a.opened).sort((x,y)=>Date.parse(y.a.opened!)-Date.parse(x.a.opened!)).slice(0,5)
 }
 return <div className="space-y-5">
  <header><h2 className="text-xl font-semibold">Welcome{profile?.display_name?', '+profile.display_name:''}</h2>
   <p className="text-sm text-muted">{now.toLocaleDateString(undefined,{dateStyle:'full'})} · {following.length?following.length+' followed games':'Follow games in Settings to personalize Intel.'}</p>
  </header>
  {error&&<p role="alert">{error}</p>}
  {!quiet&&message&&<p role="status" className="text-accent-soft">{message}</p>}
  {!pool&&!error&&<p role="status">Checking official updates…</p>}
  {pool&&p.order.filter(s=>!p.hidden.includes(s)).map(s=>{
   const daily=s==='Daily briefing'
   if(daily&&(p.frequency==='Off'||filtered))return null
   if(s==='Continue reading'&&!p.history)return null
   const items=groups[s]??[]
   if(s==='Followed games')return <section key={s} className="flex flex-wrap items-center gap-2"><h3>{s}</h3>{following.map(id=><button className={secondaryButton} key={id} aria-pressed={game===id} onClick={()=>filter(game===id?'':id)}>{title(id)}</button>)}</section>
   if(!daily&&!items.length&&s!=='Recommended intelligence')return null
   return <section key={s} className={card+' space-y-3 p-4'}>
    <h3 className="font-semibold">{daily&&p.frequency==='Weekly'?'Weekly briefing':s}{s==='Main game spotlight'&&spotlight?' · '+title(spotlight):''}</h3>
    {daily&&<p className="text-xs text-muted">{last?'Since '+new Date(last).toLocaleString():'First briefing · Last seven days'} · Reviewed changes only</p>}
    {daily&&p.frequency==='Manual'&&!manual?<button className={secondaryButton} onClick={()=>show(true)}>Show briefing</button>:
     !items.length&&<p className="text-sm text-muted">{daily?(ready?'No new verified developments match your preferences.':'Your next briefing is not due yet.'):'No matching recommendations.'}</p>}
    {items.map(row=>{
     const {a}=row,key=s+a.id
     return <div key={key} className="border-t border-line pt-3">
      <button className="w-full text-left" aria-expanded={open===key} onClick={()=>toggle(open===key?'':key)}>
       <span className="block text-xs text-accent-soft">{title(a.game_id)} · {a.replaces?'Correction · Supersedes an earlier post · ':a.scope.correction?'Correction · ':a.revision>1?'Revised · ':''}{row.live?'Confirmed live':a.scope.status==='confirmed live'?'Announced':a.scope.status} · {a.published?new Date(a.published).toLocaleDateString():'Date unavailable'}</span>
       <span className="block py-1 font-medium">{a.title}</span>
       <span className="text-xs text-muted">{row.reasons.join(' · ')}</span>
      </button>
      {open===key&&render(row)}
     </div>
    })}
    {s==='Recommended intelligence'&&visible.length>more&&<button className={secondaryButton} onClick={()=>expand(more+12)}>Show more</button>}
    {daily&&items.length>0&&<button className={secondaryButton} onClick={async()=>{
     const {data,error}=await supabase!.rpc('intel_mark_seen',{items:refs(items),brief:true})
     if(error||!data)fail('Briefing changed. Refresh to check current sources.');else refresh()
    }}>Mark briefing read</button>}
   </section>
  })}
 </div>
}
