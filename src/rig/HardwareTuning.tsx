import {useEffect,useState} from 'react'
import type {StudioSystemInfo} from '../studio/types.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {compatible,kinds,readings,revision,type View,type Command,type Kind} from './tuning.ts'

const tabs={cpu:'Processor',gpu:'Graphics',ram:'Memory'}
type Area=keyof typeof tabs
const card='grid gap-3 rounded-xl border border-line bg-surface p-4'
const field='rounded-lg border border-line bg-surface px-3 py-2 disabled:opacity-50'
export function HardwareTuning({system,advanced}:{system:StudioSystemInfo;advanced:boolean}){
 const [area,select]=useState<Area>('cpu'),[view,set]=useState<View>(),[message,fail]=useState('')
 const [name,edit]=useState(''),[kind,choose]=useState<Kind>('Default'),[uuid,pick]=useState('')
 const [busy,wait]=useState(false)
 const inventory=system.hardwareInventoryReadAt
 async function request(cmd:Command){
  wait(true);fail('')
  try{set(await desktopBridge.studio.tuning(cmd));if(cmd.kind==='save')edit('')}
  catch(e){fail(String(e))}finally{wait(false)}
 }
 useEffect(()=>{void request({kind:'inspect'})},[inventory])
 const devices=system.rigTelemetry?.nvidiaAdapters??[]
 const index=uuid?devices.findIndex(d=>d.uuid===uuid):devices.findIndex(d=>d.gpuIndex===0)
 const rows=readings(system,index).filter(r=>r.id.startsWith(area+'.'))
 const archive=view?.archive
 const pending=archive?.transactions.filter(t=>!['cancelled','restored'].includes(t.phase))??[]
 return <section className="grid gap-4 text-sm">
  <header className="flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="text-lg font-semibold">Hardware Tuning</h2><p>Read-only · Physical adjustments are disabled</p></div>
   <button className={field} disabled={busy} onClick={()=>void request({kind:'inspect'})}>Check interfaces</button>
  </header>
  {message&&<p role="alert">{message}</p>}
  <nav className="flex flex-wrap gap-2">{(Object.keys(tabs) as Area[]).map(id=><button className={field+' aria-pressed:border-current'} key={id} aria-pressed={area===id} onClick={()=>select(id)}>{tabs[id]}</button>)}</nav>
  <div className={card}>
   {area==='cpu'?<><strong>{system.cpuModel??'Processor unavailable'}</strong><p>{system.physicalCores??'—'} physical cores · {system.logicalCores??'—'} logical processors. Windows reports nominal samples, which can differ from effective clocks.</p></>:
    area==='gpu'?<>
    {system.gpuAdapters?.map((g,i)=><p key={i}>{g.name} · driver {g.driver??'unavailable'}</p>)}
    {devices.length>0?<select className={field} aria-label="Graphics sensor source" value={devices[index]?.uuid??''} onChange={e=>pick(e.target.value)}>{index<0&&<option value="">Selected adapter unavailable</option>}{devices.map(d=><option key={d.uuid} value={d.uuid}>{d.name} · GPU {d.gpuIndex}</option>)}</select>:<p>NVIDIA measurements unavailable</p>}
    <p>Fan percentage is the reported setting. Thermal margin indicates headroom. Neither establishes a safe tuning range.</p></>:
    <><strong>{system.memoryTotalBytes?(system.memoryTotalBytes/2**30).toFixed(1)+' GiB visible':'Memory unavailable'}</strong><p>Firmware settings are advisory only. Configured speed cannot establish whether XMP or EXPO is active.</p></>}
   <div className="grid gap-2 sm:grid-cols-2">{rows.map(r=><article key={r.id} className={card}>
    <span className="text-muted">{r.label}</span><strong>{r.value??'Unavailable'}</strong>
    {advanced&&<small>{r.id} · {r.status}</small>}
   </article>)}</div>
  </div>
  <div className={card}><h3>Compatibility · {rows.filter(r=>r.value).length} available readings</h3>
   <p>Driver and library detection alone cannot establish writable support. Missing sensors stay unavailable.</p>
   {advanced&&<>
    <p>Capability registry v{revision} · No ranges authorized for adjustment · Conflict detection unavailable · Stability validation pending</p>
    <p>Device fingerprint · {view?.hardware.key.slice(0,16)??'Checking'} {view&&!view.hardware.complete?' · Incomplete':''}</p>
    <p>Windows inventory and performance counters · {system.rigTelemetry?.windowsCountersAvailable?'Reporting':'Unavailable'}</p>
    <p>NVIDIA driver telemetry · {system.rigTelemetry?.nvidiaSmiAvailable?'Reporting':'Unavailable'}</p>
    {view?.adapters.map(a=><p key={a.name}>{a.name} · {a.status} · {a.detail}</p>)}
    <p>Monitoring compatibility is established per reading. A driver version alone cannot verify configuration compatibility.</p>
    <p>Configuration ownership · {view?.occupied?'Busy or protected':'No APX conflict reported'}. No third-party ownership guarantee.</p>
   </>}
  </div>
  <div className={card}><h3>Local tuning profiles · {archive?.profiles.length??0}</h3>
   <p>Profiles save intent and hardware compatibility only. There are no approved adjustable settings. Nothing is applied on startup.</p>
   {advanced&&view&&<form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void request({kind:'save',name,type:kind,expected:view.hardware.key})}}>
    <input aria-label="Profile name" placeholder="Profile name" className={field} maxLength={60} value={name} onChange={e=>edit(e.target.value)}/>
    <select aria-label="Profile intent" className={field} value={kind} onChange={e=>choose(e.target.value as Kind)}>{kinds.map(k=><option key={k}>{k}</option>)}</select>
    <button className={field} disabled={busy||!name.trim()}>Save profile</button>
   </form>}
   {view&&view.archive.profiles.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
    <span>{p.name} · {p.kind} · {compatible(p,view.hardware)?'Inventory matches':'Review required'}</span>
    {advanced&&<button className={field} disabled={busy} onClick={()=>{if(window.confirm('Delete local profile '+p.name+'?'))void request({kind:'remove',id:p.id})}}>Delete</button>}
   </div>)}
  </div>
  <div className={card}><h3>Safety lock · {archive?.disabled?'Emergency disable active':'Execution unavailable'}</h3>
   <p>Missing hardware-specific limits, fresh critical sensors or verified recovery always block execution.</p>
   {!!pending.length&&<p role="alert">Review pending recovery before making changes. APX will not write to the device.</p>}
   <div className="flex flex-wrap gap-2">
    <button className={field} disabled={!archive||busy||!!archive.disabled} onClick={()=>void request({kind:'disable'})}>Emergency disable</button>
    {archive?.disabled&&<button className={field} disabled={busy||!!pending.length} onClick={()=>void request({kind:'reset'})}>Clear emergency flag only</button>}
    {pending.length>0&&<button className={field} disabled={busy} onClick={()=>void request({kind:'cancel'})}>Cancel pending request</button>}
    <button className={field} disabled>Apply unavailable</button>
   </div>
   {advanced&&<details><summary>Transaction history · {archive?.transactions.length??0}</summary>
    {archive?.transactions.map(t=><p key={t.id}>{new Date(t.at).toLocaleString()} · {t.checks.id} · {t.phase}</p>)}
   </details>}
  </div>
 </section>
}

