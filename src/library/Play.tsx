import {useEffect,useRef,useState} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import {field,primaryButton,secondaryButton} from '../styles/ui.ts'
import {locationKey,key,type library} from './registry.ts'
import {active,running,activityFor,adapter,preferred,type Activity} from './launch.ts'
type Row=ReturnType<typeof library>[number]
const studio=desktopBridge.studio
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
 async function submit(p:Row['profiles'][number],action:'play'|'cancel'|'client'){
  if(busy.current&&action!=='cancel')return
  if(action!=='cancel')busy.current=true
  warn('')
  try{update(await studio.launchGame({action,profile:p.id,installation:locationKey(p)}))}
  catch{warn(action==='client'?'Cannot open Steam. Check its installation and protocol registration.':'Launch unavailable. Wait for any pending request to finish or refresh your registration.')}
  finally{if(action!=='cancel')busy.current=false}
 }
 return {history,error,submit}
}
export function confirmedTime(row:Row,history:Activity[]){
 return history.reduce((time,e)=>e.started&&row.profiles.some(p=>p.id===e.profile&&locationKey(p)===e.installation)?Math.max(time,e.started):time,row.played)
}
export function Play({row,uid,service,checked,details=false,rediscover}:{row:Row;uid:string;service:ReturnType<typeof useActivity>;checked?:Record<string,boolean>;details?:boolean;rediscover?:()=>void}){
 const storage=key(uid,true)+'.preferred.'+row.id
 const [once,choose]=useState('')
 const [issue,warn]=useState('')
 const [,refresh]=useState(0)
 useEffect(()=>{
  const sync=()=>refresh(x=>x+1)
  window.addEventListener('library-preference',sync)
  return ()=>window.removeEventListener('library-preference',sync)
 },[])
 if(!desktopBridge.isAvailable)return <span className="p-2 text-xs text-muted">Play requires APX Desktop</span>
 let saved=''
 try{saved=localStorage.getItem(storage)??''}catch{/* private storage unavailable */}
 const selection=once||saved
 const p=preferred(row.profiles,selection)
 const {history,submit}=service
 const events=history.filter(e=>row.profiles.some(x=>x.id===e.profile&&locationKey(x)===e.installation))
 const live=events.find(e=>running(e.state)||active(e.state))
 const event=live??(p?activityFor(history,p):events[0])
 const reason=!row.profiles.length?'Register an installation first.':!p?selection?'Preferred installation missing. Choose a replacement.':'Select an installation.':
 adapter(p)==='unavailable'?'Unsupported launcher or incomplete profile. Use the official client.':checked?.[p.id]===false?'File missing. Rediscover it or edit the profile.':''
 const pending=history.some(e=>active(e.state))
 const mode=event?.state??(reason?'Unavailable':'Ready')
 const retry=['Failed','Unavailable','Timed out','Status unknown'].includes(mode)
 function setDefault(){
  if(!p)return
  try{localStorage.setItem(storage,locationKey(p));warn('Default saved.');window.dispatchEvent(new Event('library-preference'))}
  catch{warn('Could not save preference.')}
 }
 return <div className={'space-y-2 '+(details?'':'p-3 pt-0')}>
 {row.profiles.length>0&&(details||row.profiles.length>1||!p)&&<div className="flex flex-wrap items-center gap-2">
 <select aria-label={'Installation for '+row.name} className={field+' max-w-full'} value={p?locationKey(p):''} disabled={!!live} onChange={e=>{choose(e.target.value);warn('')}}>
 <option value="" disabled>Choose installation</option>
 {row.profiles.map(x=><option key={x.id} value={locationKey(x)}>{saved===locationKey(x)?'★ ':''}{adapter(x)} · {x.primaryExecutablePath??x.name} · {checked?.[x.id]===false?'missing':checked?.[x.id]?'present':'unchecked'}</option>)}</select>
 {details&&<button className={secondaryButton} disabled={!p} onClick={setDefault}>Set default</button>}</div>}
 <div className="flex flex-wrap items-center gap-2">
 <button className={primaryButton} disabled={!!reason||pending||!!live} aria-label={'Play '+row.name} onClick={()=>{if(p){void submit(p,'play');choose('')}}}>{retry&&!reason?'Retry':'Play'}</button>
 <span role="status" className="text-xs text-muted">{mode}</span>
 {live?.state==='Validating'&&<button className={secondaryButton} onClick={()=>{const target=row.profiles.find(x=>x.id===live.profile);if(target)void submit(target,'cancel')}}>Cancel</button>}
 {details&&p&&adapter(p)==='steam'&&<button disabled={pending} className={secondaryButton} onClick={()=>void submit(p,'client')}>Open Steam</button>}
 {details&&rediscover&&(reason||retry)&&<button className={secondaryButton} onClick={rediscover}>Rediscover</button>}</div>
 <p className="text-xs text-muted">{issue||reason||event?.reason}</p>
 {details&&events.length>0&&<details><summary>Launch activity · this device</summary>{events.slice(0,12).map((e,i)=><p key={i} className="text-xs">{e.state} · {e.requested?'Requested '+new Date(e.requested).toLocaleString():'Observed externally'} {e.started&&' · Started '+new Date(e.started).toLocaleString()} {e.exited&&' · Exit observed '+new Date(e.exited).toLocaleString()} {e.reason}</p>)}</details>}
 </div>
}
