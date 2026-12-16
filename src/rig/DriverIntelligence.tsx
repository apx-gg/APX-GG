import {AttachEvidence} from '../intel/AttachEvidence.tsx'
import {driverCard} from '../intel/deviceEvidence.ts'
import {useEffect,useRef,useState} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import {observations,changes,links,matching,release,type View,type Command} from './drivers.ts'

const card='rounded-xl border border-line p-4 grid gap-3'
const field='rounded-lg border border-line bg-surface px-3 py-2 disabled:opacity-50'
const date=(n:number)=>new Date(n).toLocaleString()
export function DriverIntelligence({advanced}:{advanced:boolean}){
 const [data,set]=useState<View>(),[pending,wait]=useState(false),[error,fail]=useState('')
 const [query,filter]=useState(''),[group,choose]=useState('All')
 const started=useRef(false)
 async function run(command:Command){
  wait(true);fail('')
  try{set(await desktopBridge.studio.drivers(command))}
  catch(e){fail(String(e))}finally{wait(false)}
 }
 useEffect(()=>{if(!started.current){started.current=true;void run({kind:'view'})}},[])
 const current=data?.history[0]
 const devices=current?.devices??[]
 const groups=[...new Set(devices.map(d=>d.group))].sort()
 const rows=devices.filter(d=>(group==='All'||group===d.group)&&[d.name,d.group,d.version,d.provider,d.hardware].join(' ').toLowerCase().includes(query.toLowerCase()))
  .sort((a,b)=>Number(b.group==='Graphics')-Number(a.group==='Graphics')||a.group.localeCompare(b.group)||a.name.localeCompare(b.name))
 const open=(vendor:keyof typeof links)=>void run({kind:'open',vendor})
 return <section className="grid gap-4 text-sm">
  <header className="flex flex-wrap items-center gap-3">
   <div className="mr-auto"><h2 className="text-lg font-semibold">Driver Intelligence</h2>{current&&<AttachEvidence module="My Rig" read={()=>driverCard(current)}/>}
    <p className="text-muted">{current?current.os+' · '+date(current.checked??current.at):'Local Windows inventory'}</p></div>
   <button className={field} disabled={pending} onClick={()=>void run({kind:'refresh'})}>Refresh drivers</button>
   <button className={field} disabled={pending||!current} onClick={()=>void run({kind:'offers'})}>Check local update cache</button>
  </header>
  <p role="status" className={pending?'rig-skeleton':''}>{pending?'Reading local data…':error||data?.message}</p>
  {data&&<>
   <div className="apx-rig-dashboard-cards">
    <article className="apx-rig-status-card"><span>Installed inventory</span><strong>{current?devices.length+' devices':'Unavailable'}</strong><small>{groups.length} device groups</small></article>
    <article className="apx-rig-status-card"><span>Newer exact matches</span><strong>{data.cachedAt&&Date.now()-data.cachedAt<data.hours*3600000?devices.filter(d=>matching(d,data.offers).length).length+' devices':'Unknown'}</strong><small>{data.cachedAt?'Windows cache checked '+date(data.cachedAt):'Local Windows cache only'}</small></article>
    <article className="apx-rig-status-card"><span>Performance impact</span><strong>{data.impact[0]?.status??'Insufficient evidence'}</strong><small>Repeated controlled baselines required</small></article>
   </div>
   {data.cutoff>0&&<div className={card}><h3>Recheck optimization evidence</h3>
    <p>Evidence reset on {date(data.cutoff)}. Repeat controlled Lab runs before relying on previous results. {data.context.memory} memory records require review.</p>
    <p>Potentially stale tuning profiles · {data.context.profiles.join(', ')||'None identified'}</p></div>}
   <section className={card}><h3>Installed drivers</h3>
    <div className="flex flex-wrap gap-2"><input type="search" className={field} placeholder="Search devices or versions" aria-label="Search drivers" value={query} onChange={e=>filter(e.target.value)}/>
    <select className={field} aria-label="Device group" value={group} onChange={e=>choose(e.target.value)}>{['All',...groups].map(g=><option key={g}>{g}</option>)}</select></div>
    <div className="max-h-[28rem] overflow-auto">
     {rows.map(d=>{
      const matches=matching(d,data.offers),ref=release(d,current!.os)
      return <details key={d.id} className="border-b border-line py-3"><summary className="cursor-pointer">
       <strong>{d.name}</strong> · {d.version||'Unknown version'} · {d.provider||'Unknown provider'}
       <span className="block text-xs text-muted">{d.group} · {d.signed==null?'Signature unknown':d.signed?'Signed per Windows':'Windows reports unsigned'} · {matches.length?matches.map(o=>o.channel+' '+o.version).join(', '):ref??'Update availability unknown'}</span>
      </summary>
      <p>Installed · {d.installed?date(Date.parse(d.installed)):'Date unavailable'}</p>
      {advanced&&<p>Hardware ID · {d.hardware||'Unavailable'} · Local device key {d.id.slice(0,12)}</p>}
      {matches.map((o,i)=><p key={i}>{o.channel} · {o.title}</p>)}
      <p>{d.signed===false?'Verify the installed package with the device manufacturer.':matches.length?'Review the vendor’s compatibility list and known issues before deciding. Beta releases are for evaluation only.':'Check the official support page for this device. No conclusion about the latest release.'}</p>
      </details>
     })}
     {!rows.length&&<p>No matching inventory entries.</p>}
    </div>
   </section>
   <section className={card}><h3>Official sources</h3>
    <p>Opening a site uses your browser. APX sends no device identifiers or benchmark data. No automatic downloads or driver changes.</p>
    <div className="flex flex-wrap gap-2">{(Object.keys(links) as (keyof typeof links)[]).filter(k=>k!=='621.47').map(k=><button key={k} className={field} disabled={pending} onClick={()=>open(k)}>{k} ↗</button>)}</div>
    {current&&devices.some(d=>release(d,current.os))&&<>
     <p>RTX 5060 desktop · Windows 11 x64 · Game Ready 621.47 WHQL · 1 Dec 2026. This fixed reference does not establish the latest version.</p>
     {advanced&&<p>Release highlight · Nioh 3 color correction. Review the vendor release notes for open issues and OEM restrictions. WHQL is a certification, not a recommendation.</p>}
     <button className={field} disabled={pending} onClick={()=>open('621.47')}>NVIDIA release details ↗</button></>}
    <p>Only exact hardware IDs and newer numeric versions from cached Windows offers qualify. Recommended and optional reflect Windows metadata. Unmatched devices and unsupported releases receive no update recommendation.</p>
   </section>
   {advanced&&<>
    <section className={card}><h3>Driver history</h3>
     <p>Detection times reflect local scans. Windows signature status is reported without independent cryptographic verification.</p>
     {data.history.map((s,i)=>{
      const old=data.history[i+1]
      const nearby=observations(data.context.observations??[],s.at,data.history[i-1]?.at??Date.now())
      return <details key={s.at}><summary>{date(s.at)} · {old?[old.hardware!==s.hardware?'Hardware':'',old.software!==s.software?'Software':''].filter(Boolean).join(' + ')+' changed':'First retained inventory'}</summary>
       <p>{s.os} · Hardware {s.hardware.slice(0,12)} · Software {s.software.slice(0,12)}</p>
       {old&&changes(old,s).map(({id,from,to})=><p key={id}>{to?.name??from?.name} · {from?from.version||'Unknown':'Absent'} → {to?to.version||'Unknown':'Removed'} · {from?.provider} → {to?.provider}</p>)}
       {nearby.length>0&&<><h4>Recent activity during this interval</h4>
        <p>Grouped by observation time only. The exact installation time and active driver during each event may be unknown.</p>
        {nearby.map((v,n)=><p key={n}>{date(v.at)} · {v.source} · {v.detail}</p>)}</>}
      </details>
     })}
    </section>
    <section className={card}><h3>Controlled comparisons</h3>
     <p>At least three reviewed baselines per version, 98% coverage, same game conditions and one graphics driver change. Associations cannot establish cause.</p>
     {!data.impact.length&&<p>No eligible paired configurations. Repeat the same scenario in Optimization Lab.</p>}
     {data.impact.map((v,i)=><details key={i}><summary>{v.game} · {v.from} → {v.to} · {v.status}</summary>
      <p>{date(v.at)} · {v.before} before / {v.after} after</p>
      {v.metrics.map(m=><p key={m.name}>{m.name} · {m.before?.toFixed(2)??'Unavailable'} → {m.after?.toFixed(2)??'Unavailable'}</p>)}</details>)}
     <p>Separate context since the last evidence reset · {data.context.guard} Frame Guard sessions · {data.context.receipts} Performance Receipts · {data.context.stability} Stability Lab records. These do not enter the FPS calculation.</p>
    </section>
   </>}
   <div className={card}><h3>Local data</h3>
    <div className="flex flex-wrap gap-3">
     <label>Refresh on visit <select className={field} value={data.hours} disabled={pending} onChange={e=>void run({kind:'settings',hours:+e.target.value,keep:data.keep})}>{[6,24,72].map(n=><option key={n} value={n}>{n} hours</option>)}</select></label>
     <label>Keep snapshots <select className={field} value={data.keep} disabled={pending} onChange={e=>{if(+e.target.value>=data.keep||window.confirm('Remove older driver snapshots?'))void run({kind:'settings',hours:data.hours,keep:+e.target.value})}}>{[5,10,20].map(n=><option key={n}>{n}</option>)}</select></label>
     <button disabled={pending} className={field} onClick={()=>{if(window.confirm('Delete local driver snapshots and cached offers? Benchmark history stays separate. Earlier optimization evidence will require retesting.'))void run({kind:'clear'})}}>Delete driver history</button>
    </div>
   </div>
  </>}
 </section>
}

