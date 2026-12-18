import {gates,stage} from '../intel/release.ts'
import {useEffect,useState,useSyncExternalStore} from 'react'
import {supabase} from '../lib/supabase.ts'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {card,secondaryButton as button} from '../styles/ui.ts'
import {health,project,fields,intelligence,suspended,type Health} from './operations.ts'
const db=supabase!
const block=card+' space-y-3 p-4 text-sm overflow-auto'
const field='rounded-lg bg-card border border-line p-2 text-sm'
type Job={id:string;lane:string;created:string;state:string;reason:string;changes:number;attempts:number;due:string;finished:string;elapsed:number;bytes:number;cache_hit:boolean|null}
type Lane=Health&{lane:string;floor_minutes:number;latency:number;next_at:string;kind:string}
type Report={estimatedInput:number;estimatedOutput:number;meta:number;competition:number;feed:number;pendingReview:number;publicationSeconds:number;storageBytes:number;nodes:Lane[];usage:object[];limits:{daily:number;monthly:number;model:string};monthReserved:number;dayReserved:number}
type Config={enabled:boolean;ttl:number;retain_days:number;retries:number}
export function Estimator(){
 const [values,set]=useState(fields.map(()=>''))
 return <section className={block}><h3>Cost scenarios · estimates only</h3>
 <p>Enter a rate card in one currency. No assumed prices. A month is 30 days. Cache reuse applies only to shared article processing. Unit costs allocate the full daily estimate.</p>
 <div className="grid gap-2 md:grid-cols-3">{fields.map((name,i)=><label key={name} className="grid">{name}<input className={field} value={values[i]} type="number" min="0" step="any" onChange={e=>set(values.map((v,k)=>k===i?e.target.value:v))}/></label>)}</div>
 <table className="w-full text-left"><thead><tr>{['Users','Daily','Monthly','Per DAU','Per chat','Per processed article'].map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{[100,1000,10000,50000,100000].map(n=><tr key={n}><td>{n.toLocaleString()}</td>{(project(n,values)??Array(5).fill(null)).map((v,i)=><td key={i}>{v==null?'—':v.toLocaleString(undefined,{maximumSignificantDigits:6})}</td>)}</tr>)}</tbody></table></section>
}
export default function OperationsPanel(){
 const [data,set]=useState<{cfg:Config;lanes:Lane[];jobs:Job[];report:Report}>()
 const [message,say]=useState(''),[reload,bump]=useState(0),[page,go]=useState(0),[lane,filter]=useState(''),[status,select]=useState('')
 const [visible,show]=useState(!document.hidden)
 const policy=useResourcePolicy(),activity=useSyncExternalStore(subscribeWorkspaceActivity,getWorkspaceActivity)
 const paused=!visible||suspended(policy)||!!activity.length
 useEffect(()=>{const sync=()=>show(!document.hidden);document.addEventListener('visibilitychange',sync);return ()=>document.removeEventListener('visibilitychange',sync)},[])
 useEffect(()=>{
  if(paused)return
  const c=new AbortController(),s=c.signal
  set(undefined)
  void (async()=>{
   let q=db.from('intel_work').select('id,lane,created,state,reason,changes,attempts,due,finished,elapsed,bytes,cache_hit')
   if(lane)q=q.eq('lane',lane)
   if(status)q=q.eq('state',status)
   const [cfg,lanes,jobs,report]=await Promise.all([
    db.from('intel_ops_config').select('*').abortSignal(s).single().throwOnError(),
    db.from('intel_lanes').select('*').order('lane').limit(200).abortSignal(s).throwOnError(),
    q.order('created',{ascending:false}).order('id').range(page*60,page*60+59).abortSignal(s).throwOnError(),
    db.rpc('ops_summary').abortSignal(s).throwOnError()])
   if(!report.data)throw Error()
   if(!s.aborted)set({cfg:cfg.data,lanes:lanes.data,jobs:jobs.data,report:report.data})
  })().catch(()=>{if(!s.aborted)say('Operations unavailable. Check staff access, connection and migration.')})
  return ()=>c.abort()
 },[paused,reload,page,lane,status])
 async function act(target:string,action:string,initial?:number){
  const amount=initial===undefined?null:window.prompt(action+' · new value',String(initial))
  if(initial!==undefined&&(!amount||!Number.isInteger(+amount)))return
  if(!window.confirm('Confirm '+action+' for '+target+'? This changes dispatcher state in the connected database.'))return
  const {error}=await db.rpc('ops_control',{target,action,amount:amount===null?null:Number(amount)})
  say(error?'Rejected. Check permissions, limits and current state.':'Saved.');bump(x=>x+1)
 }
 const jobs=data?.jobs??[],r=data?.report,cfg=data?.cfg
 const counts=Array.from({length:7},(_,i)=>jobs.filter(j=>j.finished&&Math.floor((Date.now()-Date.parse(j.finished))/86400000)===6-i&&j.state==='completed').length)
 return <div className="space-y-3"><details className={block}><summary>Release readiness · {stage}</summary>
 <p>INT-009 audit snapshot · independent of live service status. Production approval pending.</p>
 <dl>{gates.map(([label,value])=><div key={label}><dt className="font-semibold">{label}</dt><dd>{value}</dd></div>)}</dl></details><header className={block}><h2 className="text-xl">Intel Operations</h2>
 <p>{import.meta.env.DEV?'Development renderer':'Packaged renderer'} · Database {new URL(import.meta.env.VITE_SUPABASE_URL).hostname} · Ask simulation only. Dispatcher state does not establish scheduler availability.</p>
 <button className={button} onClick={()=>bump(x=>x+1)}>Refresh</button> <span role="status">{paused?'Monitoring paused during protected activity.':message}</span></header>
 {!paused&&data&&r&&cfg&&<>
 <section className={block}><h3>Dispatcher · {cfg.enabled?'Enabled':'Disabled'}</h3>
 <button className={button} onClick={()=>act('dispatcher',cfg.enabled?'stop':'start')}>{cfg.enabled?'Emergency stop':'Enable dispatcher claims'}</button>
 {([['ttl',cfg.ttl],['retention',cfg.retain_days],['retries',cfg.retries]] as const).map(([k,v])=><button key={k} className={button} onClick={()=>act('dispatcher',k,v)}>{k} · {v}</button>)}
 <p>Cache TTL in seconds · history retention in days · retries after initial attempt</p>
 <p>Articles {r.feed} · Meta batches {r.meta} · Competitive records {r.competition} · Patch review {r.pendingReview} · Mean publication delay (30 days) {r.publicationSeconds??'—'} s</p>
 <p>Intel storage {r.storageBytes.toLocaleString()} bytes · Renderer cache hits {intelligence.hits} / {intelligence.hits+intelligence.misses}</p>
 <p>Estimated units reserved today {r.dayReserved} / {r.limits.daily} · Month {r.monthReserved} / {r.limits.monthly} · Model {r.limits.model}</p>
 <p>Estimated input {r.estimatedInput??'—'} · output {r.estimatedOutput??'—'} units this month</p>
 <details><summary>Usage, estimates and billed amounts · null means unavailable</summary><pre>{JSON.stringify(r.usage,null,2)}</pre></details></section>
 <section className={block}><h3>Source health · failed or stale retrieval cannot establish absence of updates</h3>
 {data.lanes.map(l=>{
 const node=r.nodes.find(n=>n.lane===l.lane)
 return <details key={l.lane}><summary>{l.lane} · {node?health({...node,last_error:l.last_error,paused:l.paused}):l.enabled?'Internal':'Disabled'} · {l.paused?'Paused':l.enabled?'Scheduled':'Lane off'}</summary>
 <p>Last attempt {node?.attempted??l.attempted??'—'} · Success {node?.success??l.success??'—'} · {l.latency??'—'} ms · failures {l.failures} · {l.last_error??'No recorded error'} · Next eligible {l.next_at}</p>
 <button className={button} onClick={()=>act(l.lane,l.enabled?'disable':'enable')}>{l.enabled?'Disable':'Enable'} lane</button>
 <button className={button} onClick={()=>act(l.lane,'interval',l.floor_minutes)}>Minimum {l.floor_minutes} min</button></details>})}</section>
 <section className={block}><h3>Jobs · current page only</h3>
 <select aria-label="Lane" className={field} value={lane} onChange={e=>{filter(e.target.value);go(0)}}><option value="">All lanes</option>{data.lanes.map(l=><option key={l.lane}>{l.lane}</option>)}</select>
 <select className={field} aria-label="State" value={status} onChange={e=>{select(e.target.value);go(0)}}><option value="">All states</option>{['pending','scheduled','processing','completed','verification required','failed','retry scheduled','cancelled','blocked','dead-lettered'].map(s=><option key={s}>{s}</option>)}</select>
 <p>{jobs.filter(j=>!j.finished).length} outstanding · {jobs.filter(j=>j.cache_hit).length} HTTP cache validations</p>
 <figure><figcaption>Completed jobs · trailing 24-hour windows, oldest first</figcaption>{counts.map((n,i)=><div key={i}><meter className="w-3/4" max={Math.max(1,...counts)} value={n}/> {n}</div>)}</figure>
 {jobs.map(j=><details key={j.id}><summary>{j.lane} · {j.state} · {j.reason}</summary>
 <p>{j.id} · attempts {j.attempts} · due {j.due} · {j.elapsed??'—'} ms · changes {j.changes??'—'} · reported content length {j.bytes??'—'}</p>
 {!j.finished&&<button className={button} onClick={()=>act(j.id,'cancel')}>Cancel and pause</button>}
 {['blocked','cancelled','dead-lettered','retry scheduled','failed'].includes(j.state)&&<button className={button} onClick={()=>act(j.id,'retry')}>Retry when eligible</button>}</details>)}
 <button disabled={!page} onClick={()=>go(page-1)}>Previous</button> · <button disabled={jobs.length<60} onClick={()=>go(page+1)}>Next</button></section></>}
 {!paused&&<Estimator/>}
 </div>
}
