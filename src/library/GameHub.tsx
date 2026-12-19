import {LaunchEditor} from './LaunchEditor.tsx'
import {lazy,Suspense,useEffect,useState,type ReactNode} from 'react'
import {Link,useSearchParams} from 'react-router-dom'
import {Star,Settings2} from 'lucide-react'
import {primaryButton,secondaryButton as btn,field} from '../styles/ui.ts'
import {desktopBridge as desktop} from '../platform/desktop.ts'
import type {StudioRecordingFile,StudioRigSnapshot} from '../studio/types.ts'
import {available} from '../intel/release.ts'
import {safeLink} from '../intel/feed.ts'
import {measurements} from '../rig/performanceReceipt.ts'
import {Play,type useActivity} from './Play.tsx'
import {key,mediaGame,type Device,type Preferences} from './registry.ts'
import {analysisStatus,canRead,eventsFor,hubUrl,loadLayout,preset,presets,scope,sessionReceipt,sizes,tabs,type Layout,type Row,type Tab,type Widget} from './hub.ts'
import {useHubData,type Source} from './hubData.ts'
import {catalog} from './shared.ts'
const SessionHistory=lazy(()=>import('./SessionHistory.tsx'))
const card='rounded-2xl border border-line bg-[#19191d] p-4 space-y-3 min-w-0 break-words'
const flex='flex flex-wrap items-center gap-2'
const stamp=(t:number|string)=>Number.isFinite(new Date(t).getTime())?new Date(t).toLocaleString():'Date unavailable'
type Props={uid:string;row:Row;rig?:StudioRigSnapshot;image?:string;status:string;checked?:Record<string,boolean>;service:ReturnType<typeof useActivity>;device:Device;store:(d:Device)=>void;prefs:Preferences;save:(p:Preferences)=>void;favorite:()=>void;art:(clear:boolean)=>void;blocked:boolean;back:(add?:boolean)=>void}
export function HubWidget({name,size,children}:{name:Widget;size:typeof sizes[number];children:ReactNode}){
 return <section className={card+(size==='Expanded'?' md:col-span-2':size==='Compact'?' text-xs':' text-sm')}><h3 className="font-semibold text-ink">{name}</h3>{children}</section>
}
export default function GameHub({uid,row,rig,status,image,checked,service,device,store,prefs,save,favorite,art,blocked,back}:Props){
 const [params,setParams]=useSearchParams()
 const id=row.id,g=catalog.find(x=>x.id===id),local=scope(uid,id)
 const [layout,set]=useState(()=>{try{return loadLayout(localStorage.getItem(local))}catch{return preset()}})
 const [notice,say]=useState(''),[online,network]=useState(navigator.onLine)
 const [notes,edit]=useState(()=>{try{return localStorage.getItem(local+'.notes')?.slice(0,2000)??''}catch{return ''}})
 const [filter,choose]=useState('All associated')
 const tab=tabs.find(t=>t===params.get('hub'))??layout.home
 const url=hubUrl(id,tab)
 const state={fromHub:url,hubOwner:uid,libraryGame:id}
 const link=(name:string,to:string,extra={})=><Link key={name} className={btn} to={to} state={{...state,...extra}}>{name}</Link>
 const tool=(name:string,mode:string,receipt?:string)=>link(name,'/my-rig',{hubRig:mode,receipt,profile:row.profiles[0]?.id})
 const intel=(name:string)=>link(name,'/intel',{librarySection:name})
 const go=(dest:Tab)=>setParams({game:id,hub:dest})
 const selected=!canRead(tab,!blocked,true)?undefined:tab==='Intel'&&g?.intel?'Intel':tab==='Studio'?'Studio':tab==='Social'?'Social':tab==='Performance'||tab==='Sessions'?'History':undefined
 const {data,files,load,paused}=useHubData(uid,row,device,!blocked,tab,selected)
 const history=typeof data.History==='object'?data.History:null
 const friends=typeof data.Social==='object'?data.Social:null
 const articles=Array.isArray(data.Intel)?data.Intel:[]
 const events=eventsFor(row,service.history)
 const sessions=rig?.gameBoost?.sessions.filter(s=>row.profiles.some(p=>p.id===s.profileId))??[]
 const profile=prefs.items[id]
 useEffect(()=>{
  const check=()=>network(navigator.onLine)
  window.addEventListener('online',check);window.addEventListener('offline',check)
  return ()=>{window.removeEventListener('online',check);window.removeEventListener('offline',check)}
 },[])
 function change(next:Layout){
  try{localStorage.setItem(local,JSON.stringify(next));set(next);say('Layout saved on this device.')}catch{say('Could not save layout.')}
 }
 function customize(p:Partial<Layout>){change({...layout,...p,preset:'Customize'})}
 function reset(){
  try{localStorage.removeItem(local);localStorage.removeItem(key(uid,true)+'.preferred.'+id);window.dispatchEvent(new Event('library-preference'));set(preset());say('Layout and installation preference reset. Module settings and notes preserved.')}catch{say('Storage unavailable.')}
 }
 function guard(s:Source,body:ReactNode){
  if(s==='Intel'&&!g?.intel)return <p>No registered Intel coverage.</p>
  if((s==='Intel'||s==='Social')&&!online)return <p>Offline · reconnect to check this information.</p>
  if((s==='History'||s==='Studio')&&!desktop.isAvailable)return <p>Available in APX Desktop.</p>
  if(paused)return <p>Optional reads paused during protected work or reduced resource use.</p>
  const value=data[s]
  if(value==='Loading')return <p role="status">Loading {s}…</p>
  if(!value||value==='Unavailable')return <><p>{value?'Information unavailable.':'Not loaded.'}</p><button className={btn} onClick={()=>load(s)}>Load {s}</button></>
  return body
 }
 function target(){
  return row.profiles.length?row.profiles.map(p=><p key={p.id}>{p.name} · {p.preset} · {p.target===undefined?'Inherited':'Override'} {p.target??rig?.settings.rigPerformanceTarget??'unknown'} {typeof (p.target??rig?.settings.rigPerformanceTarget)==='number'?'FPS':''}</p>):<p>No Rig profile associated.</p>
 }
 function briefing(n:number){
  return guard('Intel',articles.length?articles.slice(0,n).map(a=><article className="space-y-1" key={a.url}>
   <strong>{a.title}</strong><p>Confirmed live at publication · {a.authority} · {stamp(a.published)}</p>
   <p className="text-xs text-muted">Retrieved {stamp(a.retrieved)} · Version {a.version||'unspecified'} · {a.platforms?.join(', ')||'Platform unspecified'}</p>
   {a.issues?.map((issue,i)=><blockquote key={i}>{issue.quote}</blockquote>)}
   <a className="text-accent-soft underline" href={safeLink(a.url)} target="_blank" rel="noopener noreferrer">Inspect original source</a> {link('Inspect in Intel','/intel',{librarySection:'All Intel',libraryTitle:a.title})}
  </article>):<p>No current authorized live briefing returned.</p>)
 }
 function recording(f:StudioRecordingFile){
  const attached=mediaGame(f,device)===id
  return <article className={card} key={f.id}><strong>{f.name}</strong>
  <p>{f.replayOfSessionId?'Replay clip':'Recording'} · {stamp(f.modifiedAt)} · {f.durationSeconds==null?'Duration unknown':Math.round(f.durationSeconds)+' s'} · {(f.sizeBytes/1048576).toFixed(1)} MiB · {f.highlights.length} highlights</p>
  <div className={flex}>{link('Open in Studio','/studio',{recording:f.id})}{link('Open in Editor','/studio',{recording:f.id,editor:true})}
  <button className={btn} onClick={()=>store({...device,media:{...device.media,[f.id]:attached?'none':id}})}>{attached?'Unlink':'Associate with '+row.name}</button></div></article>
 }
 const readiness=<><p>{status} · {rig?rig.captureBusy?'Capture busy':'Rig snapshot available':'Rig status unavailable'}</p>
 <p>{sessions.find(s=>!s.endedAt)?.state??'No active Game Boost session reported'}</p>{desktop.isAvailable&&tool('Hardware diagnostics','diagnostics')}</>
 const objectives=<><p className="whitespace-pre-wrap">{notes||'No saved objectives or training notes.'}</p><button className={btn} onClick={()=>go('Improvement')}>Edit notes</button></>
 function friendList(n:number){
  return guard('Social',friends?.friends.length?friends.friends.slice(0,n).map(f=>{
   const thread=friends.threads?.find(t=>t.friend===f.id)
   return <div key={f.id} className={flex}>{link(f.display_name||f.username,'/players/'+encodeURIComponent(f.username))}{thread&&link('Conversation','/messages?thread='+encodeURIComponent(thread.id))}</div>
  }):<p>No visible friends list this game.</p>)
 }
 function activity(n:number){
  return events.length?events.slice(0,n).map((e,i)=><p key={i}>{e.state} · {e.started?'Process started '+stamp(e.started):e.requested?'Request '+stamp(e.requested)+' · Start time not verified':'Start time unavailable'} {e.exited&&' · Exit observed '+stamp(e.exited)} {e.reason}</p>):<p>No launch activity available for this installation.</p>
 }
 function widget(w:Widget,n:number){
  switch(w){
   case 'Quick actions':return <div className={flex}>{layout.actions.map(t=><button key={t} className={btn} onClick={()=>go(t)}>{t}</button>)}</div>
   case 'Readiness':return readiness
   case 'Target':return target()
   case 'Briefing':return briefing(1)
   case 'Friends':return friendList(n)
   case 'Sessions':return <>{activity(n)}{sessions.slice(-n).reverse().map(s=><p key={s.id}>Rig · {stamp(s.startedAt)} · {s.state}</p>)}</>
   case 'Objectives':return objectives
   default:{
    const found=files.filter(f=>!!f.replayOfSessionId===(w==='Clips')).slice(0,n)
    return guard('Studio',found.length?found.map(f=><p key={f.id}>{link(f.name,'/studio',{recording:f.id})}</p>):<p>No associated {w.toLowerCase()} returned.</p>)
   }
  }
 }
 const advanced=desktop.isAvailable&&<div className={flex}>{tool('Profiles and targets','games')}{tool('Receipts','receipts')}{tool('Frame Guard','guard')}{tool('Optimization Lab','lab')}{tool('Optimization Memory','memory')}{tool('Drivers','drivers')}</div>
 function content(){
 switch(tab){
 case 'Overview':return <div className={'grid md:grid-cols-2 xl:grid-cols-3 '+(layout.dense?'gap-2':'gap-5')}>
 {layout.cards.filter(w=>!layout.hidden.includes(w)).map(w=>{
  const size=layout.sizes[w]??'Standard'
  return <HubWidget key={w} name={w} size={size}>{widget(w,size==='Compact'?1:size==='Expanded'?5:3)}</HubWidget>
 })}
 {layout.hidden.length===layout.cards.length&&<button className={btn} onClick={()=>go('Settings')}>Show cards in Settings</button>}</div>
 case 'Performance':return <><section className={card}>{readiness}{target()}{advanced}</section>
 <section className={card}><h3>Historical evidence</h3>{guard('History',<>
 {!history?.items.length&&<p>No matching performance receipts available.</p>}
 {history?.items.slice(0,20).map(r=><article key={r.id} className={card}><p>{r.source} · {stamp(r.start)} · {r.partial?'Partial coverage':r.state}</p>
 <div className={flex}>{Object.entries(measurements(r)).filter(([,v])=>typeof v==='number'&&Number.isFinite(v)).slice(0,10).map(([k,v])=><span className="rounded-lg bg-black/30 p-2" key={k}>{k} · {Number(v).toFixed(2)}</span>)}</div>
 {!r.frames&&<p>Frame measurements unavailable.</p>}<p>Frame Guard events · {r.frames?.guard?.total??r.events?.length??'Unavailable'}</p>
 {r.events?.slice(0,5).map((e,i)=><p key={i}>{stamp(e.at)} · {e.kind} · severity {e.severity??'unknown'}</p>)}
 {tool('Open receipt','receipts',r.id)}</article>)}
 <h3>Optimization Memory · historical comparisons</h3>{history?.memory?.length?history.memory.slice(0,10).map(m=><p key={m.id}>{m.action.name} · {m.classification} · {m.confidence}</p>):<p>No comparisons available.</p>}</>)}</section></>
 case 'Intel':return <section className={card}><h3>Latest verified publications</h3>{briefing(5)}
 {g?.intel&&<><div className={flex}>{['All Intel','Patch Notes','For You','Saved','Settings'].map(intel)}
 {available('meta')&&intel('Meta Watch')}{available('competitive')&&intel('Competitive')}{available('ask')&&link('Ask Intel','/intel',{ask:{game:id}})}</div>
 <p>Open Intel to check approved statistical and competition coverage. For You follows your account preferences.</p>
 {!available('meta')&&<p>Meta Watch disabled in this build.</p>}{!available('competitive')&&<p>Competitive Intelligence disabled in this build.</p>}{!available('ask')&&<p>Ask Intel disabled in this build.</p>}</>}
 </section>
 case 'Studio':return <section className={card}><div className={flex}>
 {desktop.isAvailable&&link('Capture preferences','/studio',{capture:true})}
 <select aria-label="Media filter" className={field} value={filter} onChange={e=>choose(e.target.value)}>{['All associated','Recordings','Replay clips','Highlights','Manage associations'].map(n=><option key={n}>{n}</option>)}</select></div>
 {guard('Studio',<><p>{files.length} associated · {(files.reduce((a,b)=>a+b.sizeBytes,0)/1048576).toFixed(1)} MiB</p>
 {(!files.length&&filter!=='Manage associations')&&<p>No ready recordings linked. Choose Manage associations to review files.</p>}
 {(filter==='Manage associations'&&Array.isArray(data.Studio)?data.Studio:files.filter(f=>filter==='Highlights'?f.highlights.length:filter==='Replay clips'?f.replayOfSessionId:filter==='Recordings'?!f.replayOfSessionId:true)).map(recording)}</>)}</section>
 case 'Social':return <section className={card}><h3>Shared game interests</h3>{friendList(50)}<p>Current gameplay presence is unavailable. A profile selection is not live activity.</p>
 {friends&&!paused&&online&&<><h3>Teams</h3>{friends.teams?.length?friends.teams.map(t=>link(t.name,'/teams',{hubTeam:t.id})):<p>{friends.teams?'No matching memberships.':'Team data unavailable.'}</p>}
 <h3>Joined communities</h3>{friends.groups?.length?friends.groups.map(c=>link(c.name,'/communities/'+encodeURIComponent(c.handle))):<p>{friends.groups?'No matching communities returned.':'Communities unavailable.'}</p>}</>}
 <div className={flex}>{link('Friends','/friends')}{link('Messages','/messages')}{link('Communities','/communities')}</div></section>
 case 'Improvement':return <section className={card}><label>Personal objectives, training preferences and notes · local to this account<textarea className={field+' block min-h-40 w-full'} maxLength={2000} value={notes} onChange={e=>edit(e.target.value)}/></label>
 <button className={primaryButton} onClick={()=>{try{localStorage.setItem(local+'.notes',notes);say('Notes saved locally.')}catch{say('Could not save notes.')}}}>Save notes</button>
 <p>{analysisStatus}</p><button className={btn} onClick={()=>go('Performance')}>Review performance observations</button></section>
 case 'Sessions':return <>{desktop.isAvailable&&<Suspense fallback={<p>Loading sessions…</p>}><SessionHistory uid={uid} game={id} preset={layout.preset} blocked={blocked} receipts={history?.items} art={image}/></Suspense>}<section className={card}><h3>Launch activity · requests and process observations</h3>{activity(100)}</section>
 <section className={card}><h3>Rig sessions</h3>{!sessions.length&&<p>No matching Rig sessions available.</p>}
 {sessions.map(s=>{
 const receipt=sessionReceipt(history?.items??[],s.id,s.profileId)
 return <article className={card} key={s.id}><p>{stamp(s.startedAt)} · {s.state} · {s.endedAt&&s.endedAt>=s.startedAt?'Rig session '+Math.round((s.endedAt-s.startedAt)/1000)+' s':'Duration unavailable'}</p>
 {receipt&&<>{tool('Performance receipt','receipts',receipt.id)}<p>Frame Guard events · {receipt.frames?.guard?.total??receipt.events?.length??'Unavailable'}</p></>}</article>
 })}{guard('History',<p>Receipt links use matching Rig session and profile IDs.</p>)}<p>Game-level media is in Studio. No session-level media or debrief link is assumed from dates.</p><button className={btn} onClick={()=>go('Studio')}>Review associations</button></section></>
 case 'Settings':return <><section className={card}><h3>Hub presentation · this game only</h3>
 <div className={flex}>{presets.map(n=><button key={n} className={btn} aria-pressed={layout.preset===n} onClick={()=>change(n==='Customize'?{...layout,preset:n}:preset(n))}>{n}</button>)}</div>
 <label>Default destination<select className={field} value={layout.home} onChange={e=>customize({home:e.target.value as Tab})}>{tabs.map(t=><option key={t}>{t}</option>)}</select></label>
 <label className="block"><input type="checkbox" checked={layout.dense} onChange={()=>customize({dense:!layout.dense})}/> Compact spacing</label>
 {layout.cards.map((w,i)=><div className={flex} key={w}><label className="min-w-40"><input type="checkbox" checked={!layout.hidden.includes(w)} onChange={()=>customize({hidden:layout.hidden.includes(w)?layout.hidden.filter(a=>a!==w):[...layout.hidden,w]})}/> {w}</label>
 <select className={field+' max-w-40'} aria-label={w+' size'} value={layout.sizes[w]??'Standard'} onChange={e=>customize({sizes:{...layout.sizes,[w]:e.target.value}})}>{sizes.map(s=><option key={s}>{s}</option>)}</select>
 <button disabled={!i} className={btn} onClick={()=>{const cards=[...layout.cards];cards.splice(i,1);cards.splice(i-1,0,w);customize({cards})}}>Move up</button></div>)}
 <h3>Quick actions</h3><div className={flex}>{tabs.slice(1).map(t=><label key={t}><input type="checkbox" checked={layout.actions.includes(t)} onChange={()=>customize({actions:layout.actions.includes(t)?layout.actions.filter(v=>v!==t):[...layout.actions,t]})}/> {t}</label>)}</div>
 <button className={btn} onClick={reset}>Restore hub defaults</button></section>
 <LaunchEditor key={JSON.stringify([uid,row.id])} uid={uid} game={row.id} name={row.name}/>
 <section className={card}><h3>Game preferences</h3><div className={flex}>{desktop.isAvailable&&<><button className={btn} onClick={()=>art(false)}>Choose artwork</button><button className={btn} onClick={()=>art(true)}>Restore artwork</button></>}{link('Player identity','/profile')}{g?.intel&&link('Intel preferences','/intel',{librarySection:'Settings'})}{desktop.isAvailable&&link('Global Studio preferences','/studio',{capture:true})}{link('Global notifications','/settings')}</div>
 {target()}{advanced}<h3>Library collections</h3>
 {prefs.groups.map(group=><label className="block" key={group.name}><input type="checkbox" checked={group.ids.includes(id)} onChange={()=>save({...prefs,groups:prefs.groups.map(h=>h===group?{...h,ids:h.ids.includes(id)?h.ids.filter(v=>v!==id):[...h.ids,id]}:h)})}/> {group.name}</label>)}
 {!prefs.groups.length&&<p>Create collections in Game Library.</p>}<p>Use the installation selector above to change this device’s default. Rig and Intel overrides stay in their original settings.</p></section></>
 }
 }
 return <main className="space-y-4 pb-10 text-ink">
 <button className={btn} onClick={()=>back()}>← Game Library</button>
 <header className="relative isolate overflow-hidden rounded-2xl border border-line bg-[#101013] p-5 sm:p-8">
 {image&&<img alt="" className="absolute inset-y-0 right-0 -z-20 h-full w-full object-cover object-center sm:w-2/3" src={image}/>}
 <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black via-black/80 to-black/30"/>
 <div className="max-w-2xl space-y-3"><p className="text-xs font-semibold uppercase tracking-widest text-accent-soft">Game Hub · {layout.preset}</p>
 <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">{row.name}</h1><p>{status} · {row.played?'Last played '+stamp(row.played):'Last played unavailable'}</p>
 <div className={flex}><button className={btn} aria-pressed={!!profile?.favorite} onClick={favorite}><Star size={16}/>{profile?.favorite?'Favorited':'Favorite'}</button>
 <button className={btn} onClick={()=>go('Settings')}><Settings2 size={16}/>Game settings</button></div>
 <Play details uid={uid} row={row} service={service} checked={checked} rediscover={()=>back(true)}/></div></header>
 <nav aria-label="Game Hub" className={flex}>{tabs.map(t=><button key={t} aria-current={t===tab?'page':undefined} className={t===tab?primaryButton:btn} onClick={()=>go(t)}>{t}</button>)}</nav>
 {notice&&<p role="status">{notice}</p>}{!online&&<p>Offline · local information only.</p>}
 <div key={tab} className={(blocked?'':'apx-page-enter ')+'space-y-4'}>{content()}</div>
 </main>
}
