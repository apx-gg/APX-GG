import {useEffect,useRef,useState} from 'react'
import type {StudioSystemInfo} from '../studio/types.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {rigMetricPath} from './dashboard.ts'
import {readings} from './tuning.ts'
import {duration,initial,mib,modes,outcomes,presets,sanitized,unavailable,type Config,type State,type Command,type Run} from './stability.ts'
const card='grid gap-3 rounded-xl border border-line bg-surface p-4'
const field='rounded-lg border border-line bg-surface px-3 py-2 disabled:opacity-50'
const stamp=(n:number)=>new Date(n).toLocaleString()
function download(r:Run){
 const a=document.createElement('a')
 const url=URL.createObjectURL(new Blob([sanitized(r)],{type:'application/json'}))
 a.href=url;a.download='apx-stability-'+r.start+'.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function CompatibilityReport({report}:{report:import('./stabilitySensors.ts').Compatibility}){
 const {rows,device,workloads,at}=report
 return <details className={card}>
  <summary>Sensor compatibility · {stamp(at)} · {rows.filter(r=>r.status==='Reported').length} reported · independent verification pending</summary>
  <p>{device.cpu} · {device.drivers.join(', ')} · {device.plan} · {device.source}</p>
  <p>Snapshot at preflight. Windows System and Application log read access and AC power required. CPU package provider unavailable. GPU monitoring depends on NVIDIA driver support. No driver installation or elevation.</p>
  {workloads.map(w=><p key={w.mode}><strong>{w.mode}</strong> · {w.blocked.join(' ')||'Eligible for a fresh check and confirmation'}</p>)}
  <div className="overflow-auto max-h-96"><table className="w-full text-left text-xs"><thead><tr>{['Sensor / device','Reading','Source','Time / interval','Verification'].map(v=><th className="p-2" key={v}>{v}</th>)}</tr></thead>
  <tbody>{rows.map(row=><tr key={row.name} className="border-t border-line">
   <td className="p-2">{row.name}<br/>{row.hardware}</td>
   <td>{row.value==null?'—':Number(row.value.toFixed(2))} {row.unit}</td>
   <td>{row.source}<br/>{row.kind}</td>
   <td>{row.at?stamp(row.at):'—'}<br/>{row.interval?row.interval+' ms':'Unknown interval'}</td>
   <td>{row.status} · {row.limitation}</td>
  </tr>)}</tbody></table></div>
 </details>
}
function details(r:Run){
 const last=r.points.at(-1)
 return <div className={card}>
  <p>{r.device.cpu} · {r.device.drivers.join(', ')} · {r.device.plan} · {r.device.source}</p>
  <p>{r.config.preset} · {r.config.mode} · {r.elapsed.toFixed(1)} s · {r.coverage.toFixed(1)}% valid seconds · {r.points.length} samples</p>
  <p>Warmup {r.config.warmup} s · observation {r.config.seconds} s · cooldown {r.config.cooldown} s · {mib(r.config)} MiB configured · {r.passes} full pattern passes</p>
  <p>Reference only · {r.device.reference??'No profile'} · {r.device.key.slice(0,16)}</p>
  <div className="grid gap-2 sm:grid-cols-3">{(['cpu','gpu','memory'] as const).map(m=><figure key={m}><figcaption>{m.toUpperCase()} utilization · %</figcaption>
   <svg viewBox="0 0 300 100" className="w-full rounded bg-black/20"><path d={rigMetricPath(r.points,m)} fill="none" stroke="currentColor" strokeWidth={2}/></svg></figure>)}</div>
  <p>Last sample · CPU {last?.cpuPercent?.toFixed(1)??'—'}% · GPU {last?.gpuPercent??'—'}% · {last?.gpuClockMHz??'—'} MHz core · {last?.gpuMemoryClockMHz??'—'} MHz memory · {last?.gpuTemperatureC??'—'} °C · {last?.gpuPowerWatts??'—'} W · {last?.gpuFanPercent??'—'}% fan</p>
  <p>CPU utilization by logical processor · {last?.cpuCorePercent?.map(x=>x.toFixed(1)+'%').join(' / ')||'Unavailable'}</p>
  <p>Logical frequencies in MHz · {Object.values(last?.logicalMHz??{}).join(' / ')||'Unavailable'}</p>
  {r.device.context&&<p>Separate gaming history at start · {r.device.context.lab} Lab runs · {r.device.context.memory} Optimization Memory records · {r.device.context.guard} Frame Guard sessions</p>}
  <p>GPU thermal throttling {String(last?.thermalThrottle??'unknown')} · power throttling {String(last?.powerThrottle??'unknown')}</p>
  {r.verification&&<CompatibilityReport report={r.verification}/>}
  <h4>Event timeline</h4>
  <p>Windows logs checked through {r.logThrough?stamp(r.logThrough):'unavailable'}. Events in this time window can be unrelated.</p>
  {r.events.map((e,i)=><p key={i}>{stamp(e.at)} · {e.kind} {e.id}</p>)}
  {r.limitations.map(v=><p key={v}>{v}</p>)}
 </div>
}
export function StabilityLab({system,advanced}:{system:StudioSystemInfo;advanced:boolean}){
 const [config,set]=useState<Config>(initial),[state,show]=useState<State>(),[filter,select]=useState(''),[error,fail]=useState('')
 const [checked,ready]=useState(false),[waiting,wait]=useState(false),serial=useRef(0)
 const api=desktopBridge.studio.stability
 async function run(cmd:Command){
  const seq=++serial.current
  wait(true);fail('')
  try{
   const next=await api(cmd)
   if(seq===serial.current){show(next);ready(cmd.kind==='preflight'&&!next.blocked.length)}
  }catch(e){fail(String(e));ready(false)}finally{if(seq===serial.current)wait(false)}
 }
 useEffect(()=>{void run({kind:'view'})},[])
 useEffect(()=>{
  if(!state?.busy)return
  let running=false,live=true
  const tick=async()=>{
   if(!live||running||document.hidden)return
   running=true
   const v=serial.current
   try{const next=await api({kind:'view'});if(live&&serial.current===v)show(next)}
   catch{fail('Supervisor status unavailable. Use emergency stop.')}finally{running=false}
  }
  const timer=setInterval(tick,1000)
  return ()=>{live=false;clearInterval(timer)}
 },[state?.busy])
 const change=(patch:Partial<Config>)=>{set({...config,...patch});ready(false);fail('')}
 const live=state?.live,locked=waiting||state?.busy
 const blocked=unavailable[config.mode]
 const last=state?.history[0]
 return <section className="grid gap-4 text-sm">
  <header className="flex flex-wrap items-center gap-3"><h2 className="mr-auto text-lg font-semibold">Stability Lab</h2>
   <button className={field} disabled={!locked} onClick={()=>void run({kind:'stop'})}>Emergency stop</button></header>
  <section className={card}>
   <h3>Guided validation</h3>
   <ol className="grid gap-2 list-decimal pl-5">
    <li>Identify hardware with Check conditions. Review the sensor report and any blocking reasons.</li>
    <li>Confirm an idle baseline. Within 30 minutes, select Quick memory integrity on the same configuration.</li>
    <li>Approve each test separately. Wait through cooldown, then review the result and any incidents.</li>
    <li>Optionally check a larger region or record recovery. A clean run cannot prove hardware stability.</li>
   </ol>
   <div className="flex flex-wrap gap-2">{(['Idle baseline','Memory integrity','Recovery monitoring'] as const).map((mode,i)=>
    <button className={field} key={mode} disabled={locked} onClick={()=>change({...initial,profile:config.profile,mode})}>{['Select baseline','Select short check','Select recovery'][i]}</button>)}</div>
   {state?.verification&&<CompatibilityReport report={state.verification}/>}
  </section>
  <fieldset disabled={locked} className={card}>
   <legend>Validation sequence</legend>
   <div className="flex flex-wrap gap-2">{modes.map(mode=><button key={mode} className={field+' aria-pressed:border-current'} aria-pressed={config.mode===mode} disabled={!!unavailable[mode]} onClick={()=>change({mode})}>{mode}</button>)}</div>
   <p>CPU load requires package temperature and power sensors. GPU workload and artifact detection are unavailable. Combined execution remains locked.</p>
   <div className="flex flex-wrap gap-2">{(Object.keys(presets) as Config['preset'][]).filter(v=>advanced||v!=='Custom').map(preset=>{
    const [seconds,warmup,cooldown,intensity]=presets[preset]
    return <button className={field+' aria-pressed:border-current'} aria-pressed={config.preset===preset} key={preset} onClick={()=>change({preset,seconds,warmup,cooldown,intensity})}>{preset}</button>
   })}</div>
   <p>{duration(config)} seconds including warmup and cooldown · {mib(config)?mib(config)+' MiB in one isolated worker':'Passive observation'}</p>
   {advanced&&<><div className="flex flex-wrap gap-3">{(['seconds','warmup','cooldown'] as const).map(k=><label key={k}>{k} <input type="number" className={field+' w-24'} min={k==='seconds'?10:k==='warmup'?2:3} max={k==='seconds'?300:k==='warmup'?30:60} value={config[k]} onChange={e=>change({preset:'Custom',[k]:Number(e.target.value)})}/></label>)}
    <label>Memory intensity <select disabled={!mib(config)} className={field} value={config.intensity} onChange={e=>change({preset:'Custom',intensity:+e.target.value})}>{[1,2,3].map(i=><option key={i} value={i}>{2**(i-1)} MiB</option>)}</select></label></div>
    <label>Reference profile <select className={field} value={config.profile} onChange={e=>change({profile:e.target.value})}><option value="">None</option>{state?.profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <p>CPU concurrency unavailable. CPU package temperature, power, throttling and GPU hotspot unavailable. {readings(system,0).find(r=>r.id==='cpu.frequency')?.value??'CPU frequencies unavailable'}</p></>}
   {mib(config)>0&&<p>Application-level patterns cover a small allocation only. This cannot test all physical RAM or replace boot-time memory diagnostics.</p>}
   <div className="flex gap-2"><button className={field} onClick={()=>void run({kind:'preflight',config})}>Check conditions</button>
    <button disabled={!checked||!!blocked} className={field} onClick={()=>void run({kind:'start',config})}>Start test</button></div>
  </fieldset>
  {error&&<p role="alert">{error}</p>}
  <div className={card} role="status"><strong>Desktop safety supervisor · {live?live.phase:locked?'Checking':'Idle'}</strong>
   {live?<><progress max={duration(live.config)} value={live.elapsed} className="w-full"/><p>{Math.floor(live.elapsed)} / {duration(live.config)} seconds · {live.points.length} samples</p></>:
    <p>{checked?'Conditions passed. Starting requires confirmation and a fresh check.':state?.blocked.join(' ')||'Check conditions before starting.'}</p>}
   {advanced&&live&&details(live)}
   {!live&&last&&<p>Latest result · {last.config.mode} · {last.result} · {last.events.at(-1)?.kind??last.limitations[0]??'No reported incident'}</p>}
  </div>
  <div className={card}><h3>Local history</h3>
   <div className="flex flex-wrap gap-3"><select aria-label="Filter results" className={field} value={filter} onChange={e=>select(e.target.value)}><option value="">All outcomes</option>{outcomes.map(v=><option key={v}>{v}</option>)}</select>
   <label>Retain <select className={field} disabled={locked} value={state?.keep??20} onChange={e=>{if(window.confirm('Apply retention and remove older tests?'))void run({kind:'keep',value:+e.target.value})}}>{[10,20,50].map(v=><option key={v}>{v}</option>)}</select> tests</label></div>
   <p>History and receipts are separate. Matching conditions never certify a profile or unlock tuning.</p>
   {state?.history.filter(r=>!filter||r.result===filter).map(r=><details key={r.id}><summary>{stamp(r.start)} · {r.origin??'Legacy'} · {r.config.mode} · {r.result}</summary>
    <p>{state.key===r.device.key&&checked?'Matches last checked configuration':'Review required before comparison'}</p>
    {advanced&&details(r)}
    <button className={field} onClick={()=>download(r)}>Export sanitized JSON</button>
    <button disabled={locked} className={field} onClick={()=>{if(window.confirm('Delete this test from local history?'))void run({kind:'delete',id:r.id})}}>Delete test</button>
   </details>)}
  </div>
 </section>
}

