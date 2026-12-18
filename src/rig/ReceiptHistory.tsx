import {useLocation} from 'react-router-dom'
import {useAuth} from '../context/AuthContext.tsx'
import {AttachEvidence} from '../intel/AttachEvidence.tsx'
import {receiptCard} from '../intel/deviceEvidence.ts'
import {DecisionHistory} from './AdaptiveWorkspace.tsx'
import {useEffect,useState} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import {confidence,deltaPercent,differences,limitations,measurements,pairedComparison,shareReceipt,type PerformanceReceipt} from './performanceReceipt.ts'
import {factors,type GuardSettings} from './frameGuard.ts'
import type {OptimizationMemoryRecord} from './optimizationMemory.ts'
import type {LabComparison} from './labComparison.ts'

const api=desktopBridge.studio
const field='rounded-lg border border-line bg-surface px-3 py-2 text-sm'
const card='grid min-w-0 gap-3 rounded-xl border border-line p-4'
const num=(n?:number|null)=>n==null||!Number.isFinite(n)?'—':Number(n.toFixed(2)).toLocaleString()
const when=(n?:number)=>n?new Date(n).toLocaleString():'Unavailable'
function day(at:number){
  const date=new Date(at)
  return new Date(at-date.getTimezoneOffset()*60000).toISOString().slice(0,10)
}
const title=(r:PerformanceReceipt)=>r.game+' · '+when(r.start)+' · '+r.source
function download(r:PerformanceReceipt,ext:'json'|'csv'|'txt'){
  const url=URL.createObjectURL(new Blob([shareReceipt(r,ext)],{type:ext==='json'?'application/json':ext==='csv'?'text/csv':'text/plain'}))
  const link=document.createElement('a')
  link.href=url;link.download='APX-receipt-'+r.start+'.'+ext
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
function Graph({values,label}:{values:number[];label:string}){
  if(values.length<2||document.hidden)return null
  const max=Math.max(...values,1)
  return <figure><figcaption>{label} · 0–{num(max)}</figcaption>
    <svg viewBox="0 0 640 96" role="img" aria-label={label} className="w-full rounded bg-black/25">
      <polyline fill="none" stroke="#53d9be" strokeWidth="2" points={values.map((v,i)=>i*632/(values.length-1)+','+(92-87*v/max)).join(' ')}/>
    </svg>
  </figure>
}
function Comparison({c,open,advanced}:{c:LabComparison;open:(id:string)=>void;advanced:boolean}){
  return <section className={card}>
    <h3 className="font-semibold">Controlled Lab evidence · {c.action}</h3>
    <strong>{c.outcome}</strong>
    <p>{confidence(c)} · {c.pairs.length} matched pairs ({2*c.pairs.length} runs) · saved {when(c.at)}</p>
    {c.reasons.map(reason=><p key={reason}>{reason}</p>)}
    {c.pairs.length>0&&<>
      <p>Mean FPS change {num(c.mean)}% · run-to-run SD {num(c.deviation)} percentage points · margin ±{num(c.margin)} points</p>
      <div className="overflow-x-auto"><table className="w-full text-left tabular-nums"><thead><tr>{['Metric','Baseline','Optimized','Change','Change %'].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{c.metrics.slice(0,advanced?undefined:3).map(m=><tr key={m.label}><td>{m.label}</td>{[m.base,m.test,m.difference,deltaPercent(m.base,m.difference)].map((v,i)=><td key={i}>{num(v)}</td>)}</tr>)}</tbody>
      </table></div>
      {advanced&&c.pairs.map((p,i)=><div key={p.optimized} className="flex flex-wrap items-center gap-2">
        Pair {i+1} · {num(p.change)}% FPS · quality {p.baselineQuality??'unknown'} → {p.optimizedQuality??'unknown'}
        <button className={field} onClick={()=>open(p.baseline)}>Baseline evidence</button>
        <button className={field} onClick={()=>open(p.optimized)}>Optimized evidence</button>
      </div>)}
    </>}
  </section>
}
export function ReceiptHistory({advanced,openLab,links}:{advanced:boolean;openLab?:(id?:string)=>void;links:GuardSettings['links']}){
  const [data,set]=useState<Awaited<ReturnType<typeof api.receipts>>>()
  const [memory,remember]=useState<OptimizationMemoryRecord[]>([])
  const {state}=useLocation(),{user}=useAuth()
  const requested=user&&state?.hubOwner===user.id&&typeof state.receipt==='string'?state.receipt:''
  const [game,filter]=useState(''),[from,begin]=useState(''),[to,end]=useState(''),[selected,select]=useState<string>(requested),[other,compare]=useState('')
  const [error,fail]=useState(''),[pending,busy]=useState(false)
  async function load(command?:Parameters<typeof api.receipts>[0]){
    busy(true);fail('')
    try{set(await api.receipts(command))}
    catch{fail('Could not read or save local receipts. Retry before closing.')}
    finally{busy(false)}
  }
  useEffect(()=>{
    void load()
    void api.getRigOptimizationMemory().then(m=>remember(m.records)).catch(()=>fail('Optimization Memory unavailable.'))
  },[])
  const all=data?.items??[]
  const items=all.filter(r=>(!game||r.profile===game)&&(!from||day(r.start)>=from)&&(!to||day(r.start)<=to))
  const r=items.find(v=>v.id===selected)??(requested&&selected===requested?undefined:items[0])
  const b=items.find(v=>v.id===other&&v.id!==r?.id)
  const f=r?.frames,m=f??r?.measurement
  const trend=r?items.filter(v=>v.frames&&!differences(r,v).length).reverse():[]
  const linked=r?all.filter(v=>v.source==='Lab'&&v.profile===r.profile&&r.source==='Gameplay'&&
    (v.session===r.session||links.some(l=>l.session===r.session&&'lab/'+l.run===v.id))):[]
  const c=r&&b?pairedComparison(r,b):r?.comparison??(r?.source==='Lab'?all.find(v=>v.comparison?.pairs.some(p=>'lab/'+p.baseline===r.id))?.comparison:undefined)
  const open=(id:string)=>openLab?.(id)
  const records=memory.filter(record=>[...record.baselineRunIds,...record.optimizedRunIds].some(id=>'lab/'+id===r?.id||linked.some(v=>v.id==='lab/'+id)))
  const actions=r?.actions??[]
  return <section className="grid min-w-0 gap-4 text-sm">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Performance Receipts</h2>
      <button className={field} disabled={pending} onClick={()=>void load()}>Refresh history</button>
    </header>
    <p>Saved on this PC after monitoring ends. Deleting a receipt leaves original Lab, Game Boost and recovery records intact.</p>
    {(error||data?.error)&&<p role="alert">{error||'Some receipts could not be saved. Check local storage.'}</p>}
    <div className="flex flex-wrap items-end gap-3">
      <label>Game <select className={field} value={game} onChange={e=>filter(e.target.value)}><option value="">All games</option>
        {[...new Map(all.map(v=>[v.profile,v.game]))].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label>From <input className={field} type="date" value={from} onChange={e=>begin(e.target.value)}/></label>
      <label>Through <input className={field} type="date" value={to} onChange={e=>end(e.target.value)}/></label>
      <label>Keep latest <select className={field} disabled={!data||pending} value={data?.keep??30} onChange={e=>{
        const keep=Number(e.target.value)
        if(keep>=all.length||window.confirm('Delete '+(all.length-keep)+' older receipts?'))void load({keep})
      }}>{[10,30,60,100].map(v=><option key={v}>{v}</option>)}</select></label>
    </div>
    {!r?<p>{pending?'Loading receipts…':'No matching receipts. Monitor a registered game or complete a Lab capture.'}</p>:<>
      <select className={field+' w-full'} aria-label="Receipt" value={r.id} onChange={e=>{select(e.target.value);compare('')}}>
        {items.map(v=><option key={v.id} value={v.id}>{title(v)} · {v.state}{v.partial?' · Partial':''}</option>)}
      </select>
      <section className={card}>
        <h3 className="text-lg font-semibold">{r.game} · {r.source} · {r.partial?'Partial report':'Complete report'}</h3>
        <p>{r.state} · {when(r.start)} → {r.state==='interrupted'||r.state==='recovered'?'last observed ':''}{when(r.end)} · {r.end?num(Math.max(0,r.end-r.start)/60000)+' min':'duration unavailable'}</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Object.entries({'Average FPS':f?.average,'1% low':f?.low1,'On target %':f?.target?.percent,'Coverage %':m?.coveragePercent}).map(([k,v])=>
          <div className="rounded-lg bg-black/20 p-3" key={k}>{k}<strong className="block text-xl">{num(v)}</strong></div>)}</div>
        {r.context.management&&<details><summary>Resource profile · {r.context.management.policy.profile}</summary>
          <p>Protected · {r.context.management.protected.join(', ')}</p><p>Deferred · {r.context.management.deferred.join(', ')||'None'}</p>
          {r.context.management.events.map((e,i)=><p key={i}>{new Date(e.at).toLocaleTimeString()} · {e.name} · {e.state}</p>)}</details>}
        <p>Objective · {r.objective??'unavailable'} {typeof r.objective==='number'?'FPS':''} · quality {m?.quality??'unavailable'} · {f?.guard?.total??r.events?.length??'—'} {r.source==='Lab'?'retained ':''}Frame Guard events</p>
        <p>{r.source==='Stability'?'Stability observation only. No gaming evidence.':r.source==='Center'?'Manual action outside gameplay.':r.source==='Gameplay'?'Ordinary gameplay. Scene changes can affect results.':'Lab capture · only reviewed matched runs qualify for comparisons.'} {r.partial?'Some measurements or the session boundary are incomplete.':''}</p>
        {r.source==='Lab'&&<button className={field} onClick={()=>open(r.id.slice(4))}>Open original Lab run</button>}
        {linked.map(v=><button className={field} key={v.id} onClick={()=>open(v.id.slice(4))}>Linked Lab capture · {when(v.start)} · {v.state}</button>)}
        {records.map(v=><p key={v.id}>Optimization Memory · {v.action.name} · {v.classification} · {v.confidence} confidence · separate benchmark evidence</p>)}
      </section>
      <section className={card}>
        <h3 className="font-semibold">Optimization activity · session restoration {r.restoration}</h3>
        {(r.restoration==='conflict'||actions.some(a=>/conflict|failed/i.test(a.restoration??'')))&&<strong>Recovery required. Check for external configuration changes and review optimization history.</strong>}
        {!actions.length&&<p>No recorded optimization transaction. Recommendations alone do not change settings.</p>}
        {actions.map(a=><div key={a.id}><strong>{a.name} · {a.result}</strong> · {a.permission} · restoration {a.restoration??'unverified'}
          {advanced&&<p className="break-all">{a.original} → {a.requested} · attempted {when(a.attemptedAt)} · verified {when(a.verifiedAt)} · restored {when(a.restoredAt)} · {a.id}</p>}</div>)}
        {r.note&&<p>Session note · {r.note}</p>}
      </section>
      {r.decisions?.length?<section className={card}><h3>Adaptive Performance · {r.decisions.at(-1)?.mode}</h3>
        <p>{r.decisions.at(-1)?.reason}</p>
        <DecisionHistory history={r.decisions} open={openLab}/></section>:null}
      <label>Compare with <select className={field+' w-full'} value={b?.id??''} onChange={e=>compare(e.target.value)}>
        <option value="">Saved evidence for this receipt</option>
        {items.filter(v=>v.id!==r.id&&v.profile===r.profile).map(v=><option key={v.id} value={v.id}>{title(v)}</option>)}
      </select></label>
      {b&&!c&&<p>No validated Lab pair. {differences(r,b).length?'Differences or exclusions · '+differences(r,b).join(', '):'Observed averages only · '+num(f?.average)+' and '+num(b.frames?.average)+' FPS. No attribution.'}</p>}
      {c&&<Comparison c={c} open={open} advanced={advanced}/>}
      {!c&&!b&&<p>No controlled comparison saved for this receipt.</p>}
      {advanced&&<>
        <section className={card}><h3 className="font-semibold">Measurements · {r.provider??'Application presents when available'}</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">{Object.entries(measurements(r)).map(([k,v])=><p key={k}>{k} · {num(v)}</p>)}</div>
          <p>{r.targetMessage} Live percentiles and lows cover up to the last 6,000 intervals. The Lab uses its measured window.</p>
          <Graph values={f?.history??[]} label="Last presentation intervals (ms)"/>
          <Graph values={trend.map(v=>v.frames!.average)} label="Recorded configuration match · average FPS oldest to newest, descriptive only"/>
          <details><summary>Hardware and recorded conditions</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(r.context.machine??'Unavailable',null,2)}</pre></details>
        </section>
        <section className={card}><h3 className="font-semibold">Frame Guard timeline</h3>
          {r.source==='Lab'&&<small>Retained gameplay events timestamped inside this measurement window. The live monitor may have retained only part of the window. These events never affect benchmark scores.</small>}
          {!r.events?.length&&<p>{r.events?'No retained events.':'Unavailable for this capture.'}</p>}
          {r.events?.map((e,i)=><details key={i}><summary>{when(e.at)} · {e.kind} · severity {e.severity??'—'} · {num(e.duration)} ms</summary>
            <p>Possible contributors · {factors(e.sample).join(', ')||'Unavailable'} · snapshots within 2.5 seconds</p>
            <pre className="whitespace-pre-wrap break-all">{JSON.stringify(e,null,2)}</pre></details>)}
        </section>
      </>}
      <section className={card}><h3 className="font-semibold">APX footprint and hardware</h3>
        <p>Observed workers · {r.context.workers.join(', ')||'Unavailable'} · Protected workloads observed · {r.context.workloads.join(', ')||'None recorded'}</p>
        <table className="w-full text-left tabular-nums"><thead><tr><th>Reading</th><th>Mean</th><th>Peak</th><th>Samples</th></tr></thead>
          <tbody>{Object.entries(r.context.totals).filter(([k])=>advanced||/Tree|Electron/.test(k)).map(([k,v])=><tr key={k}><td>{k}</td><td>{num(v.mean)}</td><td>{num(v.peak)}</td><td>{v.n}</td></tr>)}</tbody></table>
        {!r.context.totals['Tree CPU %']&&<p>Insufficient stable process-tree CPU samples.</p>}
        <small>{limitations} Dashes mean unavailable.</small>
      </section>
      <p>Share a sanitized copy without game names, paths, raw notes or identifiers. Timestamps are retained.</p>
      <AttachEvidence module="My Rig" read={()=>receiptCard(r)}/><div className="flex flex-wrap gap-2">{(['json','csv','txt'] as const).map(ext=><button key={ext} className={field} onClick={()=>download(r,ext)}>{ext==='txt'?'Readable report':ext.toUpperCase()}</button>)}
        <button className={field+' ml-auto'} disabled={pending} onClick={()=>{if(window.confirm('Delete this local receipt?'))void load({remove:r.id})}}>Delete receipt</button>
      </div>
    </>}
  </section>
}
