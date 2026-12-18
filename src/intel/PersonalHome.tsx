import {available} from '../intel/release.ts'
import {AskEntry} from './AskEntry.tsx'
import {intelligence,suspended,windowOpen} from './operations.ts'
import {useEffect,useMemo,useState,useSyncExternalStore,type ReactNode} from 'react'
import {useAuth} from '../context/AuthContext.tsx'
import {useAppState} from '../context/AppState.tsx'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {desktopRecorder} from '../studio/desktopRecorder.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {supabase} from '../lib/supabase.ts'
import {card,secondaryButton} from '../styles/ui.ts'
import {briefing,due,eligible,rank,type Defaults,type Item,type Ranked,type Settings} from './personal.ts'
import {games as artwork} from '../data/library.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {coverage,emptyBrief,widgetRows,noticeWindow,type Snapshot} from './experience.ts'
import type {Source,Game} from './feed.ts'
type Props={sources:Source[];games:Game[];following:string[];defaults:Defaults;p:Settings;last:string|null;game:string;category:string;search:string;filter:(id:string)=>void;render:(r:Ranked)=>ReactNode;refresh:()=>void}
function listenRecording(fn:()=>void){
  window.addEventListener('apx-studio-changed',fn)
  return ()=>window.removeEventListener('apx-studio-changed',fn)
}
const refs=(rows:Ranked[])=>rows.map(({a})=>({id:a.id,revision:a.revision}))
export function PersonalHome({sources,games,following,defaults,p,last,game,category,search,filter,render,refresh}:Props){
 const {profile,user}=useAuth()
 const activity=useSyncExternalStore(subscribeWorkspaceActivity,getWorkspaceActivity)
 const recording=useSyncExternalStore(listenRecording,desktopRecorder.getRecordingState)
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
    const data=await intelligence.read<Item[]>('personal/'+user?.id,'pool/'+game,controller.signal,async signal=>{
     const r=await supabase!.rpc('intel_personal_pool',{game:game||null}).abortSignal(signal)
     if(r.error)throw r.error
     return r.data
    })
    if(!controller.signal.aborted)set(data)
   }catch{if(!controller.signal.aborted)fail('Personalized updates are unavailable. Refresh to retry.')}
  })()
  return ()=>controller.abort()
 },[game,user?.id])
 const unavailable=useMemo(()=>coverage(following,sources,now.getTime()),[following,sources,now])
 const rows=useMemo(()=>rank((pool??[]).filter(a=>!unavailable.includes(a.game_id)),p,defaults,following,now.getTime()),[pool,p,defaults,following,now,unavailable])
 const ready=(['Daily','Weekly'].includes(p.frequency)&&p.zone?windowOpen({zone:p.zone},now,true,last,p.frequency==='Weekly'):due(p.frequency,last,now))&&(p.frequency!=='Manual'||manual)
 const digest=useMemo(()=>briefing(rows,last,now,p.frequency),[rows,last,now,p.frequency])
 const filtered=!!(game||category||search)
 const protectedWork=activity.length>0||recording!=='idle'
 const quiet=!available('notifications')||protectedWork||suspended(policy)||!windowOpen(p)||!notificationsEnabled
 useEffect(()=>{
  const cutoffKey='apx.intel.suppress.'+user?.id
  if(policy.game&&!p.queue&&p.mode!=='Disabled'&&p.delivery==='In Intel with reminder'){
   const suppress=()=>{try{localStorage.setItem(cutoffKey,String(Date.now()))}catch{/* Storage unavailable */}}
   suppress()
   return suppress
  }
  if(!pool||quiet||filtered||(p.mode==='Daily briefing only'&&p.hidden.includes('Daily briefing'))||p.delivery!=='In Intel with reminder'||p.mode==='Disabled'||document.hidden)return
  const c=new AbortController()
  const isBrief=p.mode==='Daily briefing only'
  if(isBrief&&!windowOpen(p,new Date(),true,last,p.frequency==='Weekly'))return
  void (async()=>{
   try{
    const {policy:overlay}=await desktopBridge.overlay.getSettings()
    const dnd=overlay.dnd==='on'&&(overlay.until===null||overlay.until>Date.now())||(overlay.whileRecording&&desktopRecorder.getRecordingState()!=='idle')
    const list=eligible(noticeWindow(isBrief?(ready?digest:[]):rows,p.queue,Number(localStorage.getItem(cutoffKey)??0)),p.mode,{enabled:notificationsEnabled,game:policy.game,optional:policy.optional,dnd})
    if(!list.length||c.signal.aborted||document.hidden)return
    const {data,error}=await supabase!.rpc('ops_deliver',{items:refs(list),digest:isBrief,device_zone:Intl.DateTimeFormat().resolvedOptions().timeZone}).abortSignal(c.signal)
    if(!error&&data&&!c.signal.aborted&&!document.hidden&&windowOpen(p))notice(isBrief?'Your briefing has new reviewed updates.':data+' new reviewed updates match your notice settings.')
   }catch{/* Optional reminders fail closed. */}
  })()
  return ()=>c.abort()
 },[pool,quiet,filtered,p,ready,digest,rows,notificationsEnabled,policy.game,policy.optional,user?.id])
 const visible=rows.filter(({a})=>(!category||a.categories.includes(category))&&a.title.toLowerCase().includes(search.toLowerCase()))
 const spotlight=game||following.find(id=>p.games[id]?.tier==='Primary')||following.find(id=>p.games[id]?.tier==='Secondary')||following[0]
 const title=(id:string)=>games.find(g=>g.id===id)?.title??id
 const cover=artwork.find(g=>g.id===spotlight)?.coverImage
 const snapshot:Snapshot={rows:visible,digest,main:spotlight,settings:p,ready,unavailable:unavailable.length,followed:following.length}
 const groups:Record<string,Ranked[]>={
  'Daily briefing':widgetRows(snapshot,'Daily briefing','expanded'),
  'Main game spotlight':widgetRows(snapshot,'Main game spotlight','standard'),
  'Important updates':widgetRows(snapshot,'Important updates','expanded'),
  'Recommended intelligence':visible.slice(0,more),
  'Recently published':widgetRows(snapshot,'Recently published','expanded'),
  'Saved articles':widgetRows(snapshot,'Saved articles','expanded'),
  'Continue reading':widgetRows(snapshot,'Continue reading','expanded')
 }
 return <div className="intel-edition" data-static={protectedWork||policy.game||!policy.animations||!policy.optional}>
  <header className="intel-mast"><div className="intel-kicker">APX Intel &nbsp; / &nbsp; Personal edition</div><h2 className="text-xl font-semibold">Welcome{profile?.display_name?', '+profile.display_name:''}</h2>
   <p className="text-sm text-muted">{now.toLocaleDateString(undefined,{dateStyle:'full'})} · {following.length?following.length+' followed games':'Follow games in Settings to personalize Intel.'}</p>
  </header>
  {error&&<p role="alert">{error}</p>}
  {!quiet&&message&&<p role="status" className="text-accent-soft">{message}</p>}
  {!pool&&!error&&<div role="status" className="intel-loading"><span className="sr-only">Checking official updates…</span><i/><i/><i/></div>}
  {pool&&!!unavailable.length&&<p role="status" className="intel-warning">Coverage incomplete · {unavailable.map(title).join(', ')} — official sources unavailable, stale or awaiting verification.</p>}
  {pool&&p.order.filter(s=>!p.hidden.includes(s)).map(s=>{
   const daily=s==='Daily briefing'
   if(daily&&(p.frequency==='Off'||filtered))return null
   if(s==='Continue reading'&&!p.history)return null
   const items=groups[s]??[]
   if(s==='Followed games')return <section key={s} className="intel-wide flex flex-wrap items-center gap-2"><h3>{s}</h3>{following.map(id=><button className={secondaryButton} key={id} aria-pressed={game===id} onClick={()=>filter(game===id?'':id)}>{title(id)}</button>)}</section>
   if(!daily&&!items.length&&s!=='Recommended intelligence'&&!(s==='Main game spotlight'&&spotlight))return null
   return <section key={s} data-section={s} className={card+' intel-module space-y-3 p-4'}>
    {s==='Main game spotlight'&&cover&&<div className="intel-art"><img src={cover} alt="" loading="lazy" decoding="async"/></div>}
    {daily&&<AskEntry label="What does this mean for me?" seed={{game:game||spotlight||following[0],question:'Explain latest update'}}/>}
    <h3 className="font-semibold">{daily&&p.frequency==='Weekly'?'Weekly briefing':s==='Recently published'?'Latest verified updates':s}{s==='Main game spotlight'&&spotlight?' · '+title(spotlight):''}</h3>
    {daily&&<p className="text-xs text-muted">{last?'Since '+new Date(last).toLocaleString():'First briefing · Last seven days'} · Reviewed changes only</p>}
    {daily&&p.frequency==='Manual'&&!manual?<button className={secondaryButton} onClick={()=>show(true)}>Show briefing</button>:
     !items.length&&<p className="text-sm text-muted">{daily?(emptyBrief(ready,unavailable.length,following.length)):'No matching recommendations.'}</p>}
    {items.map(row=>{
     const {a}=row,key=s+a.id
     return <div key={key} className="border-t border-line pt-3">
      <button className="w-full text-left" aria-expanded={open===key} onClick={()=>toggle(open===key?'':key)}>
       <span className="block text-xs text-accent-soft">{title(a.game_id)} · {a.replaces?'Correction · Supersedes an earlier post · ':a.scope.correction?'Correction · ':a.revision>1?'Revised · ':''}{row.live?'Confirmed live':a.scope.status==='confirmed live'?'Announced':a.scope.status} · {a.published?new Date(a.published).toLocaleDateString():'Date unavailable'}</span>
       <span className="block py-1 font-medium">{a.title}</span>
       <span className="text-xs text-muted">{row.reasons.map(v=>v==='Followed game'?'You follow '+title(a.game_id):v).join(' · ')}</span>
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
