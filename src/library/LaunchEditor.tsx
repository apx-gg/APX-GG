import {categories,decode,describe,policy} from './notifications.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {useState} from 'react'
import {Link} from 'react-router-dom'
import {profiles} from '../rig/resources.ts'
import {field,secondaryButton as btn,primaryButton} from '../styles/ui.ts'
import {captureModes,readBook,keys,plain,templates,resolve,removeProfile,saveProfile,sequence,type Actions,type Book,type Preset,type Template} from './profiles.ts'

export function load(uid:string,game:string):Book{
 try{return readBook(localStorage,uid,game)}
 catch{return {defaults:plain,items:[],preferred:''}}
}
export function Options({value,base,set}:{value:Partial<Actions>;base:Actions;set:(v:Partial<Actions>)=>void}){
 const quiet=decode(value.quiet??base.quiet)
 function change(patch:Partial<typeof quiet>){set({...value,quiet:policy({...quiet,...patch})})}
 return <>{(['monitor','capture','quiet','mode'] as const).map(k=>{
  const label=k==='capture'?'Recording and replay · use current Studio source and audio':k==='monitor'?'Performance · request shared My Rig monitoring':k==='quiet'?'Notifications · defer routine social overlays, keep calls and critical alerts':'Resource management · temporary APX mode'
  if(k==='quiet')return <fieldset key={k} className="space-y-2"><legend>{label}</legend>
   <select aria-label="Launch notifications" className={field} value={value.quiet===undefined?'':!value.quiet?'off':quiet.mode} onChange={e=>{
    const mode=e.target.value
    if(!mode){const next={...value};delete next.quiet;set(next)}
    else if(mode==='off')set({...value,quiet:false})
    else change({mode})
   }}>
    <option value="">Inherit · {base.quiet?describe(base.quiet):'Off'}</option>
    <option value="off">Off</option><option value="social">Defer social notifications</option><option value="dnd">Overlay Do Not Disturb</option>
   </select>
   {(value.quiet??base.quiet)&&<><p>Allow through this filter. Existing delivery preferences still apply. Important alerts, recording, replay and safety stay protected.</p>
   <div className="flex flex-wrap gap-3">{categories.map((category,i)=>quiet.mode==='social'&&i>=4?null:<label key={category}>
    <input type="checkbox" checked={!!(quiet.mask&(1<<i))} onChange={()=>change({mask:quiet.mask^(1<<i)})}/> {category}</label>)}</div>
   <label><input type="checkbox" checked={quiet.summary} onChange={()=>change({summary:!quiet.summary})}/> Show deferred count in session details after release</label></>}
  </fieldset>
  const format=(x:string|boolean)=>typeof x==='boolean'?x?'On':'Off':x
  return <label key={k} className="grid gap-1">{label}
   <select className={field} value={String(value[k]??'')} onChange={e=>{
    const v=e.target.value,next={...value}
    if(!v)delete next[k]
    else if(k==='capture')next.capture=v as Actions['capture']
    else if(k==='mode')next.mode=v as Actions['mode']
    else next[k]=v==='true'
    set(next)
   }}>
    <option value="">Inherit · {format(base[k])}</option>
    {(k==='capture'?captureModes:k==='mode'?['Unchanged',...profiles]:[true,false]).map(x=><option key={String(x)} value={String(x)}>{format(x)}</option>)}
   </select></label>
 })}</>
}
export function Preview({value}:{value:Actions}){
 const list=sequence(value)
 return <ol className="space-y-1 text-xs text-muted">
 <li>1. Play opens verified Steam games directly. Standalone games and new automation may need confirmation. Review permissions in Game Hub Settings.</li>
 <li>2. Launch. After process confirmation · {list.join(' → ')||'No automation'}.</li>
 <li>3. On exit or lost observation · {list.length?'release owned actions, retain shared workloads and manual changes':'end tracking'}.</li>
 <li>Optional failures leave gameplay alone. Windows validation pending. Battery Saver requires battery power.</li>
 </ol>
}
const blank:Preset={id:'',name:'',base:'Custom',changes:{}}
export function LaunchEditor({uid,game,name}:{uid:string;game:string;name:string}){
 const [book,update]=useState(()=>load(uid,game))
 const [draft,edit]=useState(book.items.find(x=>x.id===book.preferred)??blank)
 const [message,say]=useState('')
 function commit(change:(b:Book)=>Book,global=false){
  try{
   const k=keys(uid,game),current=readBook(localStorage,uid,game)
   const next=change(current)
   if(global)localStorage.setItem(k.global,JSON.stringify(next.defaults))
   else localStorage.setItem(k.game,JSON.stringify({items:next.items,preferred:next.preferred}))
   update(next)
   if(!global)edit(next.items.find(x=>x.id===next.preferred)??blank)
   window.dispatchEvent(new Event('library-preference'));say('Saved locally.')
  }catch(e){say(e instanceof Error?e.message:'Cannot save profiles.')}
 }
 const value=resolve(book,draft)
 return <section className="rounded-2xl border border-line p-4 space-y-3 text-sm">
 <h3 className="font-semibold">Launch profiles · {name}</h3>
  {desktopBridge.isAvailable&&<button className={btn} onClick={()=>void desktopBridge.studio.launchGame({action:'permissions'}).catch(()=>say('Cannot open permissions.'))}>Inspect, revoke or disable automation</button>}
 <p>Game and installation · applies to this title. Choose the device installation above. Presentation settings are independent.</p>
 <select className={field} aria-label="Edit launch profile" value={draft.id} onChange={e=>edit(book.items.find(x=>x.id===e.target.value)??blank)}>
 <option value="">New profile</option>{book.items.map(x=><option key={x.id} value={x.id}>{x.id===book.preferred?'★ ':''}{x.name}</option>)}</select>
 <input className={field} maxLength={48} aria-label="Launch profile name" placeholder="Profile name" value={draft.name} onChange={e=>edit({...draft,name:e.target.value})}/>
 <label>Start from <select className={field} value={draft.base} onChange={e=>edit({...draft,base:e.target.value as Template,changes:{}})}>
 {Object.keys(templates).map(x=><option key={x}>{x}</option>)}</select></label>
 <p>Custom inherits the global default. Other templates start with no automation except Competitive monitoring and Content Creator readiness. Changing templates clears unsaved overrides.</p>
 <Options value={draft.changes} base={resolve(book,{...draft,changes:{}})} set={changes=>edit({...draft,changes})}/>
 <p>Recording and replay · Native session requires a configured full session or Both, selected source, destination and explicit native approval. Both includes replay. Moments-only and automatic markers unavailable. Existing captures continue. <Link className={btn} to="/settings/recording">Studio preferences</Link></p>
 <p>Communication · calls and shares continue. Presence and team automation unavailable.</p>
 <label className="block"><input type="checkbox" checked={!!draft.brief} onChange={e=>edit({...draft,brief:e.target.checked})}/> Intel · show cached Game Hub headlines before play, when available</label>
 <label className="block"><input type="checkbox" checked={!!draft.ask} onChange={e=>edit({...draft,ask:e.target.checked})}/> Ask in Library before activating this profile for externally launched games</label>
 <p>Session tracking · verified processes only. External games default to observation. Each activation needs approval.</p>
 <p>Post-session behavior · temporary actions release automatically. Review available receipts in My Rig. Monitoring shows matched Game Boost, target and Frame Guard data. My Rig retains all optimization permissions and restoration. Session recaps are optional. Hardware tuning stays locked.</p>
 <Preview value={value}/>
 <div className="flex flex-wrap gap-2">
 <button className={primaryButton} onClick={()=>commit(b=>saveProfile(b,draft))}>Save and prefer</button>
 {draft.id&&<><button className={btn} onClick={()=>commit(b=>saveProfile(b,{...draft,name:draft.name+' copy'},true))}>Duplicate</button>
 <button className={btn} onClick={()=>commit(b=>removeProfile(b,draft.id))}>Delete profile</button></>}
 <button className={btn} onClick={()=>edit({...draft,changes:{}})}>Reset overrides</button>
 <button className={btn} onClick={()=>commit(b=>({...b,preferred:''}))}>Use global for this game</button>
 <button className={btn} onClick={()=>commit(b=>({...b,defaults:value}),true)}>Use actions as global default</button>
 <button className={btn} onClick={()=>commit(b=>({...b,defaults:plain}),true)}>Reset global to Play Only</button>
 </div><p role="status">{message}</p></section>
}
