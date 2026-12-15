import {useEffect,useRef,useState} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import {defaults,profiles,type Preferences,type Monitor} from './resources.ts'
import type {RigResourceSample} from './telemetry.ts'
const field='rounded-lg border border-line bg-surface px-3 py-2'
const card='grid gap-3 rounded-xl border border-line p-4'
const metrics:[string,string,(s:RigResourceSample)=>number|null|undefined][]=[
 ['APX tree CPU','%',s=>s.tree?.cpu],['APX private memory',' MiB',s=>s.tree?.bytes==null?null:s.tree.bytes/1048576],
 ['Processes in tree','',s=>s.tree?.count],['System CPU','%',s=>s.cpuPercent],['System GPU','%',s=>s.gpuPercent],
 ['System VRAM',' MiB',s=>s.vramUsedBytes==null?null:s.vramUsedBytes/1048576],['System disk active','%',s=>s.diskActivePercent],
 ['System network in',' KiB/s',s=>s.networkReceiveBytesPerSecond==null?null:s.networkReceiveBytesPerSecond/1024],
 ['System network out',' KiB/s',s=>s.networkSendBytesPerSecond==null?null:s.networkSendBytesPerSecond/1024]
]
const toggles=[
 ['automatic','Automatic management','Adapt to pressure, focus, gameplay and battery. Turn off to pin the preferred profile.'],
 ['gaming','Gaming Priority','Prefer fewer optional tasks while playing in automatic mode.'],
 ['background','Unfocused activity','Allow optional work while the visible window is unfocused.'],
 ['refresh','Optional refresh','Allow periodic social refresh, and editor artwork where the profile permits.'],
 ['animations','Decorative animations','Allow decorative motion in Full Experience and Balanced.'],
 ['acceleration','Desktop hardware acceleration','Applies after a full restart. Disabling it can increase CPU use and affect media playback.'],
 ['deferExports','Defer new editor exports during gameplay','Ask you to retry later. Running exports and recording quality are unchanged.']
] as const
export function ResourceMonitor({onReport}:{onReport?:(at:number,items:string[])=>void}={}){

 const [data,set]=useState<Monitor>(),[seconds,range]=useState(60),[error,fail]=useState(''),[saving,busy]=useState(false)
 const version=useRef(0)
 useEffect(()=>{
  if(!desktopBridge.isAvailable)return
  const api=desktopBridge.studio.resources()
  let live=true,timer:number|undefined,running=false
  const tick=async()=>{
   if(!live||document.hidden||running)return
   running=true
   const epoch=version.current
   let interval=2
   try{
    const d=await api.resourceMonitor(true)
    if(d&&live&&epoch===version.current){fail('');set(d);onReport?.(d.samples.at(-1)?.at??0,d.report.protected);interval=d.prefs.interval}
   }catch(e){if(live)fail(String(e))}
   finally{running=false;if(live&&!document.hidden)timer=window.setTimeout(tick,interval*1000)}
  }
  const sync=()=>{
   clearTimeout(timer)
   if(!live||document.hidden)void api.resourceMonitor(false).catch(()=>{})
   else void tick()
  }
  sync();document.addEventListener('visibilitychange',sync)
  return ()=>{live=false;document.removeEventListener('visibilitychange',sync);sync()}
 },[])
 if(!desktopBridge.isAvailable)return <p>Resource Monitor requires APX Desktop.</p>
 if(!data)return <p role="status">{error||'Opening Resource Monitor…'}</p>
 const {prefs,report,states}=data
 async function update(patch:Partial<Preferences>){
  busy(true);fail('');version.current++
  try{const result=await desktopBridge.studio.resources().resourceMonitor(true,{...prefs,...patch});if(result)set(result)}
  catch(e){fail(String(e))}finally{version.current++;busy(false)}
 }
 const cutoff=Date.now()-1000*seconds
 const recent=data.samples.filter(s=>s.at>=cutoff)
 const tree=[...new Map(recent.filter(s=>s.tree&&s.tree.at>=cutoff).map(s=>[s.tree!.at,s])).values()]
 return <section className="grid gap-4 text-sm">
  <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">APX Resource Monitor</h2>
   <strong>{report.policy.profile}</strong>
   <select aria-label="Measurement window" className={field} value={seconds} onChange={e=>range(+e.target.value)}>{[15,60,120].map(n=><option key={n} value={n}>Last {n} s</option>)}</select></header>
  {error&&<p role="alert">{error}</p>}
  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{metrics.map(([title,unit,get],i)=>{
   const values=(i<3?tree:recent).map(get).filter((v):v is number=>v!=null&&Number.isFinite(v))
   return <article key={title} className={card}><span>{title}</span>{values.length?<><strong className="text-lg">{(values.reduce((a,b)=>a+b,0)/values.length).toFixed(2)}{unit} avg</strong>
    <small>{Math.max(...values).toFixed(2)}{unit} peak · {values.length} samples</small></>:<span>Unavailable</span>}</article>
  })}</div>
  <p className="text-muted">Tree readings include observed descendants and exclude shared memory. CPU needs consecutive stable process sets. System readings include other apps. Per-module costs and APX GPU, disk and network attribution are unavailable.</p>
  <div className={card}><h3>Protected workloads</h3><p>{report.protected.join(' • ')}</p>
   <p>Deferred · {report.deferred.join(' • ')||'None'}</p>
   <details><summary>Module activity and suspended services</summary>{Object.entries(states).map(([k,v])=><p key={k}>{k} · {v}</p>)}</details>
   <details><summary>Electron processes and observed workers</summary>{data.processes.map(p=><p key={p.pid}>{p.type} · PID {p.pid}</p>)}<p>{tree.at(-1)?.tree?.workers.join(', ')}</p></details>
   <details><summary>Recent lifecycle transitions</summary>{[...report.events].reverse().map((v,i)=><p key={i}>{new Date(v.at).toLocaleTimeString()} · {v.name} · {v.state}</p>)}</details>
  </div>
  <fieldset className={card} disabled={saving}><legend>Resource and Performance</legend>
   <label>Preferred profile <select className={field} value={prefs.preferred} onChange={e=>void update({preferred:e.target.value as Preferences['preferred']})}>{profiles.map(p=><option key={p}>{p}</option>)}</select></label>
   {toggles.map(([key,title,help])=><label key={key}><input type="checkbox" checked={prefs[key]} onChange={e=>void update({[key]:e.target.checked})}/> {title}<small className="block text-muted">{help}</small></label>)}
   <label>Monitor sample interval <select className={field} value={prefs.interval} onChange={e=>void update({interval:+e.target.value})}>{[1,2,5].map(s=><option key={s} value={s}>{s} s</option>)}</select></label>
   <p>Game capture and benchmark sampling stay independent.</p>
   <button className={field} onClick={()=>void update(defaults)}>Restore resource defaults</button>
  </fieldset>
 </section>
}

