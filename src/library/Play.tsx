import {Play as PlayIcon,Loader,Gamepad2} from 'lucide-react'
import {intelligence} from '../intel/operations.ts'
import {safeLink} from '../intel/feed.ts'
import {Link} from 'react-router-dom'
import {hubUrl} from './hub.ts'
import {Options,load,Preview} from './LaunchEditor.tsx'
import {resolve,sequence,type Actions} from './profiles.ts'
import {useEffect,useRef,useState} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import {field,primaryButton,secondaryButton} from '../styles/ui.ts'
import {locationKey,key,type library} from './registry.ts'
import {active,running,activityFor,adapter,preferred,type Activity} from './launch.ts'
type Row=ReturnType<typeof library>[number]
const studio=desktopBridge.studio
function Brief({uid,game}:{uid:string;game:string}){
 const [titles,set]=useState<string[]>([])
 useEffect(()=>{
  let active=true
  const result=intelligence.cached(uid,'hub-brief/'+game)
  result?.then(value=>{
   if(active&&Array.isArray(value))set(value.filter(a=>a?.authority&&typeof a.title==='string'&&safeLink(a.url)&&Date.parse(a.published)<=Date.now()).slice(0,3).map(a=>a.title+' · '+a.authority))
  }).catch(()=>{})
  return ()=>{active=false}
 },[uid,game])
 return <aside className="text-xs">{titles.length?titles.map((x,i)=><p key={i}>{x}</p>):'No verified briefing cached.'}</aside>
}
function Duration({start}:{start:number}){
 const [now,tick]=useState(Date.now)
 useEffect(()=>{
  const timer=setInterval(()=>tick(Date.now()),10000)
  return ()=>clearInterval(timer)
 },[])
 return <span> · {Math.max(0,Math.floor((now-start)/60000))} min confirmed</span>
}
export function useActivity(){
 const [history,update]=useState<Activity[]>([])
 const [error,warn]=useState('')
 const busy=useRef(false)
 useEffect(()=>{
  if(!desktopBridge.isAvailable)return
  let mounted=true
  const refresh=()=>{if(!document.hidden)studio.launchGame({action:'status'}).then(rows=>{if(mounted)update(rows)}).catch(()=>{if(mounted)warn('Launch status unavailable.')})}
  const off=studio.onGameActivity(rows=>{if(!document.hidden)update(rows)})
  window.addEventListener('focus',refresh)
  document.addEventListener('visibilitychange',refresh)
  refresh()
  return ()=>{mounted=false;off();window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
 },[])
 async function submit(p:Row['profiles'][number],action:'play'|'cancel'|'client'|'release'|'activate'|'primary',options?:Actions,sessionId?:string,named?:string){
  if(busy.current&&action!=='cancel')return
  if(action!=='cancel')busy.current=true
  warn('')
  try{
   const rows=await studio.launchGame({action,...named&&{named},...sessionId&&{sessionId},...options&&{options},profile:p.id,installation:locationKey(p)})
   update(rows)
   return rows.find(x=>x.profile===p.id&&x.installation===locationKey(p))
  }
  catch{warn(action==='client'?'Cannot open Steam. Check its installation and protocol registration.':'Launch unavailable. Wait for any pending request to finish or refresh your registration.')}
  finally{if(action!=='cancel')busy.current=false}
 }
 return {history,error,submit}
}
export function confirmedTime(row:Row,history:Activity[]){
 return history.reduce((time,e)=>e.started&&row.profiles.some(p=>p.id===e.profile&&locationKey(p)===e.installation)?Math.max(time,e.started):time,row.played)
}
export function Play({row,uid,service,checked,details=false,rediscover}:{row:Row;uid:string;service:ReturnType<typeof useActivity>;checked?:Record<string,boolean>;details?:boolean;rediscover?:()=>void}){
 const [picked,pick]=useState<string>()
 const [overrides,override]=useState<Partial<Actions>>({})
 const [preview,show]=useState(false)
 const book=load(uid,row.id)
 const current=book.items.find(x=>x.id===(picked??book.preferred))
 const plan=resolve(book,current,overrides)
 const storage=key(uid,true)+'.preferred.'+row.id
 const [once,choose]=useState('')
 const [issue,warn]=useState('')
 const [,refresh]=useState(0)
 useEffect(()=>{
  const sync=()=>refresh(x=>x+1)
  window.addEventListener('library-preference',sync)
  return ()=>window.removeEventListener('library-preference',sync)
 },[])
 const [native,status]=useState<string>()
 useEffect(()=>{
  if(!preview||plan.capture==='Off'||!studio.nativeStatus)return
  let ok=true
  void studio.nativeStatus().then(x=>{
   if(ok)status(x.phase!=='idle'?'Advisory · preserve existing '+x.phase:x.available&&x.sourceId?'Ready · selected native source. Storage checked at activation.':'Unavailable · select a native source in Studio.')
  }).catch(()=>{if(ok)status('Unavailable · Studio status')})
  return ()=>{ok=false}
 },[preview,plan.capture])
 if(!desktopBridge.isAvailable)return <span className="p-2 text-xs text-muted">Play requires APX Desktop</span>
 let saved=''
 try{saved=localStorage.getItem(storage)??''}catch{/* private storage unavailable */}
 const selection=once||saved
 const p=preferred(row.profiles,selection)
 const {history,submit}=service
 const events=history.filter(e=>row.profiles.some(x=>x.id===e.profile&&locationKey(x)===e.installation))
 const live=events.find(e=>running(e.state)||active(e.state))
 const event=live??(p?activityFor(history,p):events[0])
 const reason=!row.profiles.length?'No supported launch profile.':!p?selection?'Preferred installation missing. Choose a replacement.':'Select an installation.':
 adapter(p)==='unavailable'?'Unsupported launcher or incomplete profile. Use the official client.':checked?.[p.id]===false?'File missing. Rediscover it or edit the profile.':''
 const session=event?.session
 const labelKey=key(uid,true)+'.lastLaunch.'+row.id
 let label=''
 try{
  const saved=JSON.parse(sessionStorage.getItem(labelKey)??'null')
  if(session&&saved?.id===session.id&&typeof saved.name==='string')label=saved.name.slice(0,48)
 }catch{/* Profile labels never authorize actions. */}
 async function start(profile:Row['profiles'][number],automate:boolean,externalId?:string){
  const result=await submit(profile,externalId?'activate':'play',automate?plan:undefined,externalId,automate&&!externalId&&!Object.keys(overrides).length?current?.id:undefined)
  if(!result?.session?.approved||!result.requested&&!externalId)return
  const name=automate?current?.name??'Global':'Play Only'
  try{sessionStorage.setItem(labelKey,JSON.stringify({id:result.session.id,name}));refresh(v=>v+1)}catch{/* Session storage unavailable. */}
 }
 const target=row.profiles.find(x=>x.id===event?.profile)
 const external=event?.requested===null&&event.state==='Running'&&!session?.approved
 const pending=history.some(e=>active(e.state))
 const mode=event?.state??(reason?'Unavailable':'Ready')
 const retry=['Failed','Unavailable','Timed out','Status unknown'].includes(mode)
 function setDefault(){
  if(!p)return
  try{localStorage.setItem(storage,locationKey(p));warn('Default saved.');window.dispatchEvent(new Event('library-preference'))}
  catch{warn('Could not save preference.')}
 }
 if(!details){
  const playing=!!live&&running(live.state)
  const text=playing?'Playing':live?'Launching…':'Play'
  const Icon=playing?Gamepad2:live?Loader:PlayIcon
  return <button className="gl-play" title={reason||text} aria-label={text+' '+row.name} disabled={!!reason||pending||!!live}
   onClick={()=>{if(p)void start(p,true)}}><Icon size={15} fill={live?'none':'currentColor'}/>{text}</button>
 }
 return <div className={'space-y-2 '+(details?'':'p-3 pt-0')}>
 {row.profiles.length>0&&(details||row.profiles.length>1||!p)&&<div className="flex flex-wrap items-center gap-2">
 <select aria-label={'Installation for '+row.name} className={field+' max-w-full'} value={p?locationKey(p):''} disabled={!!live} onChange={e=>{choose(e.target.value);warn('')}}>
 <option value="" disabled>Choose installation</option>
 {row.profiles.map(x=><option key={x.id} value={locationKey(x)}>{saved===locationKey(x)?'★ ':''}{adapter(x)} · {x.primaryExecutablePath??x.name} · {checked?.[x.id]===false?'missing':checked?.[x.id]?'present':'unchecked'}</option>)}</select>
 {details&&<button className={secondaryButton} disabled={!p} onClick={setDefault}>Set default</button>}</div>}
 <div className="flex flex-wrap items-center gap-2">
 {current?.brief&&!live&&<Brief key={row.id} uid={uid} game={row.id}/>}
 {p&&!live&&<>
 <select className={field+' max-w-full'} aria-label={'Launch profile for '+row.name} value={current?.id??''} onChange={e=>{pick(e.target.value);override({})}}>
 <option value="">Global · {sequence(book.defaults).join(', ')||'Play Only'}</option>
 {book.items.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
 <button className={secondaryButton} onClick={()=>{if(preview)override({});show(!preview)}}>{preview?'Cancel':'Preview'}</button>
 {preview&&<div className="w-full space-y-2"><p>{row.name} · {p.primaryExecutablePath} · {current?.name??'Global'}</p>
 <p>{reason?'Blocking · '+reason:p&&adapter(p)==='steam'&&!sequence(plan).length?'Opens in Steam':'Requires confirmation · installation and launcher rechecked at launch'}</p>
 {plan.capture!=='Off'&&<p>{native??'Checking Studio…'}</p>}
 <p>Only this launch</p><Options base={resolve(book,current)} value={overrides} set={override}/>
 <Preview value={plan}/><Link className={secondaryButton} to={hubUrl(row.id,'Settings')}>Edit profile</Link></div>}
 <button className={secondaryButton} disabled={!!reason||pending} onClick={()=>{void start(p,false);override({});show(false)}}>Play without automation</button></>}
 <button className={primaryButton} disabled={!!reason||pending||!!live} aria-label={'Play '+row.name} onClick={()=>{if(p){void start(p,true);choose('');override({});show(false)}}}>{retry&&!reason?'Retry':'Play'}</button>
 <span role="status" className="text-xs text-muted">{mode}</span>
 {live?.state==='Validating'&&<button className={secondaryButton} onClick={()=>{const target=row.profiles.find(x=>x.id===live.profile);if(target)void submit(target,'cancel')}}>Cancel</button>}
 {details&&p&&adapter(p)==='steam'&&<button disabled={pending} className={secondaryButton} onClick={()=>void submit(p,'client')}>Open Steam</button>}
 {details&&rediscover&&(reason||retry)&&<button className={secondaryButton} onClick={rediscover}>Rediscover</button>}</div>
 {session&&<div className="w-full text-xs"><strong>{row.name} · {label&&label+' · '}{session.stage}</strong>
 {session.confirmed&&<span> · confirmed {new Date(session.confirmed).toLocaleTimeString()}</span>}
 {live&&session.confirmed&&running(live.state)&&<Duration start={session.confirmed}/>}
 {session.primary&&live&&' · Primary'}
 {external&&current?.ask&&target&&<button className={secondaryButton} onClick={()=>void start(target,true,session.id)}>Activate {current.name}?</button>}
 {session.plan&&<p>{sequence(session.plan).join(' · ')||'Play Only'}</p>}
 <details><summary>Session details</summary>
 {target&&live&&running(live.state)&&!session.primary&&<button className={secondaryButton} onClick={()=>void submit(target,'primary',undefined,session.id)}>Make primary</button>}
 {session.rig&&<div>
 <p>Game Boost · {session.rig.state} · target {session.rig.target??'unavailable'} · Frame Guard events {session.rig.guard??'unavailable'}</p>
 <p>My Rig owns {session.rig.transactions} applied actions · restoration {session.rig.restoration}</p>
 {session.rig.ended&&<Link to={hubUrl(row.id,'Sessions')} className={secondaryButton}>Check matching Performance Receipt</Link>}
 </div>}
 {session.deferred!==undefined&&<p>Deferred overlays during this session · {session.deferred}</p>}
 {session.changes.map(c=><p key={c.key}>{c.key} · {c.verified??'unverified'} · {c.outcome}</p>)}
 {session.issues.map(x=><p key={x}>{x}</p>)}
 <p>Studio · {session.capture?.status??"No automated capture"} {session.capture?.replay?"· Replay requested":""}</p>
 <Link className={secondaryButton} to="/my-rig">My Rig</Link> <Link className={secondaryButton} to="/studio">Studio</Link>
 {(session.stage==='Recovery required'&&session.changes.length>0||session.capture&&['Checking','Starting','Recording'].includes(session.capture.status)||session.changes.some(c=>c.outcome==='pending'))&&<button className={secondaryButton} onClick={()=>{const target=row.profiles.find(x=>x.id===event?.profile);if(target)void submit(target,'release',undefined,session.id)}}>Disable automation and restore</button>}
 </details></div>}
 <p className="text-xs text-muted">{issue||reason||event?.reason}</p>
 {details&&events.length>0&&<details><summary>Launch activity · this device</summary>{events.slice(0,12).map((e,i)=><p key={i} className="text-xs">{e.state} · {e.requested?'Requested '+new Date(e.requested).toLocaleString():'Observed externally'} {e.started&&' · Started '+new Date(e.started).toLocaleString()} {e.exited&&' · Exit observed '+new Date(e.exited).toLocaleString()} {e.reason}</p>)}</details>}
 </div>
}
