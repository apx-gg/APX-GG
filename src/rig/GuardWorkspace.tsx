import {useEffect,useState} from 'react'
import type {RigGameSession} from './gameBoost.ts'
import {factors,guardMessage,type GuardReport,type GuardSettings} from './frameGuard.ts'
import {desktopBridge} from '../platform/desktop.ts'
import type {LabRun} from './lab.ts'

const fmt=(n?:number|null)=>n==null?'unavailable':n.toFixed(1)
const level=['','Low','Moderate','High']
const field='rounded border border-line bg-surface p-2'
const stamp=(s:RigGameSession)=>s.gameName+' · '+new Date(s.startedAt).toLocaleString()
function Chart({g,p,budget,colors}:{g:GuardReport;p:GuardSettings;budget?:number;colors:Partial<Record<'cpu'|'gpu',string>>}){
  const end=g.points.at(-1)?.at
  if(!end)return <p>Waiting for a full second of presentations.</p>
  const start=end-p.duration*1000,points=g.points.filter(pt=>pt.at>=start)
  const top=Math.ceil(Math.max(20,budget??0,...points.map(pt=>p.showPeaks?pt.peak:pt.mean)))
  const x=(at:number)=>800*(at-start)/(end-start)
  const y=(ms:number)=>160-150*ms/top
  return <figure className="rounded-lg border border-line p-3">
    <figcaption>{p.duration} s · Mean (white) {p.showPeaks&&'/ peak (amber)'} 0–{top} ms · {budget?'Target '+budget.toFixed(2)+' ms (dashed)':'No fixed budget'} · Event (red)</figcaption>
    {(p.overlay||p.showTarget)&&<p>{p.overlay&&<><span style={{color:colors.cpu}}>CPU</span> / <span style={{color:colors.gpu}}>GPU</span> </>}{p.showTarget&&<span style={{color:'#34d399'}}>time on target</span>} · 0–100% · gaps unavailable</p>}
    <svg viewBox="0 0 800 170" className="w-full bg-black/40" role="img" aria-label="Presentation times with event markers">
      {budget&&<path d={'M0 '+y(budget)+'h800'} stroke="#94a3b8" strokeDasharray="5 4"/>}
      {points.map((pt,i)=>{
        const prev=points[i-1]
        return <g key={pt.at}><title>{new Date(pt.at).toLocaleTimeString()} · P99 {fmt(pt.p99)} ms · SD {fmt(pt.sd)} ms · on target {fmt(pt.met)}% · CPU {fmt(pt.cpu)}% · GPU {fmt(pt.gpu)}%</title>
          {p.showPeaks&&<line x1={x(pt.at)} x2={x(pt.at)} y1={y(pt.mean)} y2={y(pt.peak)} stroke="#fbbf24" strokeWidth="3"/>}
          <circle cx={x(pt.at)} cy={y(pt.mean)} r={2} fill="white"/>
          {prev&&pt.at-prev.at<1800&&(['mean','cpu','gpu','met'] as const).map(k=>{
            const a=prev[k],b=pt[k],ms=k==='mean'
            if(a==null||b==null||(!ms&&!(k==='met'?p.showTarget:p.overlay)))return null
            return <line key={k} x1={x(prev.at)} x2={x(pt.at)} y1={ms?y(a):160-1.5*a} y2={ms?y(b):160-1.5*b}
              stroke={ms?'white':k==='met'?'#34d399':colors[k]??(k==='cpu'?'#dc143c':'#7ea7ff')} strokeWidth={2}/>
          })}
        </g>
      })}
      {g.events.filter(e=>e.at>=start&&e.at<=end).map(e=><circle key={e.kind+e.at} cx={x(e.at)} cy={y(e.ms)} r={4} fill="#fb4661"><title>{e.kind} · {fmt(e.ms)} ms</title></circle>)}
    </svg>
  </figure>
}
export function GuardWorkspace({sessions,p,save,stop,openLab,colors}:{
  sessions:RigGameSession[];p:GuardSettings;save:(p:GuardSettings)=>void;stop:(id:string)=>void;openLab?:(id?:string)=>void;colors:Partial<Record<'cpu'|'gpu',string>>
}){
  const [id,select]=useState(''),[kind,filter]=useState(''),[order,sort]=useState('Newest')
  const [runs,setRuns]=useState<LabRun[]>([]),[error,setError]=useState('')
  useEffect(()=>{void desktopBridge.studio.labState().then(state=>setRuns(state.runs)).catch(()=>setError('Lab history unavailable'))},[])
  const list=[...sessions].reverse(),s=list.find(v=>v.id===id)??list[0],f=s?.report?.frames,g=f?.guard
  const events=(g?.events??[]).filter(e=>!kind||e.kind===kind).sort((a,b)=>order==='Severity'?b.severity-a.severity:order==='Duration'?b.duration-a.duration:b.at-a.at)
  const link=p.links.find(l=>l.session===s?.id)
  const options=runs.filter(r=>r.status==='accepted'&&r.config.profileId===s?.profileId)
  return <section className="grid gap-4 text-sm">
    <h2 className="text-xl font-semibold">Frame Guard</h2>
    <p>Enable PresentMon for your game in Games. Menus, loading and focus changes can resemble performance problems. These are observations only.</p>
    <div className="flex flex-wrap gap-4">
      {([['enabled','Enable Frame Guard'],['silent','Silent monitoring'],['post','Post-session summary'],['overlay','CPU and GPU'],['showTarget','Target achievement'],['showPeaks','Peak frame times']] as const).map(([k,title])=>
        <label key={k}><input type="checkbox" checked={p[k]} onChange={()=>save({...p,[k]:!p[k]})}/> {title}</label>)}
    </div>
    <div className="flex flex-wrap gap-3">
      {([['sensitivity','Sensitivity',[80,100,120]],['minimum','Minimum severity',[1,2,3]],['cooldown','Alert interval (s)',[30,120,300]],['retention','Events per capture',[10,20,40]],['duration','Graph seconds',[30,60,120]]] as const).map(([k,title,values])=>
        <label key={k}>{title} <select className={field} value={p[k]} onChange={e=>save({...p,[k]:Number(e.target.value)})}>{values.map(v=><option key={v} value={v}>{k==='minimum'?level[v]:k==='sensitivity'?v===80?'High':v===100?'Normal':'Low':v}</option>)}</select></label>)}
    </div>
    {!p.enabled&&<p>Monitoring disabled. Saved sessions remain available.</p>}
    {!s?<p>Insufficient measurement data. No sessions recorded.</p>:<>
      <select aria-label="Session" className={field} value={s.id} onChange={e=>select(e.target.value)}>{list.map(v=><option value={v.id} key={v.id}>{stamp(v)} · {v.endedAt?'Ended':'Live'}</option>)}</select>
      <strong>{guardMessage(g,s.endedAt??Date.now())}</strong>
      <p>Objective · {s.report?.objective?.target??'unavailable'} · {fmt(f?.target?.percent)}% on target · {f?.target?.episodes??'—'} sustained misses · {fmt(f?.rolling?.deviation)} ms rolling SD</p>
      <p>{s.report?.provider} · {fmt(f?.average)} FPS average · P95 {fmt(f?.p95)} ms · P99 {fmt(f?.p99)} ms · SD {fmt(f?.deviation)} ms · {fmt(f?.coveragePercent)}% coverage · {g?.total??0} recorded events</p>
      {!document.hidden&&g?.points&&<Chart g={g} p={p} budget={f?.target?.budget} colors={colors}/>}
      {g?.events.some(e=>e.afterPlan)&&<strong>Performance dropped soon after a verified plan change. Other factors may explain this. Review the session before restoring.</strong>}
      {s.state==='boost-active'&&s.appliedActions.length>0&&<details><summary>Review temporary plan · {s.report?.plan}</summary>
        <p>Stop this session and request verified restoration of the original plan. External changes can block restoration.</p>
        <button className={field} onClick={()=>stop(s.profileId)}>Stop session and restore</button></details>}
      <div className="flex gap-3 items-center"><h3>Timeline</h3>
        <select aria-label="Filter events" className={field} value={kind} onChange={e=>filter(e.target.value)}><option value="">All events</option><option value="stutter">Spikes</option><option>microstutter</option><option>degradation</option></select>
        <select aria-label="Order events" className={field} value={order} onChange={e=>sort(e.target.value)}><option>Newest</option><option>Severity</option><option>Duration</option></select>
      </div>
      {!events.length&&<p>No matching events.</p>}
      {events.map(e=><details key={e.kind+e.at} className="border-b border-line pb-2"><summary>{new Date(e.at).toLocaleTimeString()} · {level[e.severity]} · {e.kind==='stutter'?'Spike':e.kind} · {fmt(e.ms)} ms · duration {fmt(e.duration)} ms</summary>
        <p>{e.quality??'Legacy event'} · deviation {fmt(e.delta)} ms · objective {e.objective??s.report?.objective?.target??'unknown'} · budget {fmt(e.budget)} ms · over budget {fmt(e.budget?Math.max(0,e.ms-e.budget):null)} ms · {f?.quality}</p>
        <p>Possible contributors · {factors(e.sample).join(', ')||'Insufficient evidence'}. Nearby readings can miss short events.</p>
        {e.sample?<><p>Sample offset {fmt(e.sample.at-e.at)} ms · CPU clock {fmt(e.sample.cpuClockMHz)} MHz · CPU temperature and CPU power unavailable</p>
          <div className="grid grid-cols-2 gap-2 break-all">{Object.entries(e.sample).map(([k,v])=><span key={k}>{k} · {v==null?'unavailable':String(v)}</span>)}</div>
          <p>Unlisted sensors and process readings unavailable.</p></>:<p>No telemetry within 2.5 seconds.</p>}
      </details>)}
      <h3>Optimization Memory · gameplay context only</h3>
      <p>Link this timeline to a reviewed benchmark for this game. Links have no effect on benchmark scores or optimization decisions. {error}</p>
      <select className={field} aria-label="Linked benchmark" value={link?.run??''} onChange={e=>{const links=p.links.filter(l=>l.session!==s.id);if(e.target.value)links.push({session:s.id,run:e.target.value});save({...p,links:links.slice(-60)})}}>
        <option value="">No linked benchmark</option>{options.map(r=><option key={r.id} value={r.id}>{new Date(r.at).toLocaleString()} · {r.plan?.name??'Baseline'}</option>)}
      </select>
      {link&&options.some(r=>r.id===link.run)&&<button className={field} onClick={()=>openLab?.(link.run)}>Inspect linked benchmark</button>}
      <h3>Other captures · same profile, uncontrolled conditions</h3>
      {list.filter(v=>v.profileId===s.profileId&&v.id!==s.id&&v.report?.frames).map(v=><button className={field} key={v.id} onClick={()=>select(v.id)}>{stamp(v)} · {fmt(v.report?.frames?.average)} FPS · P99 {fmt(v.report?.frames?.p99)} ms · {fmt(v.report?.frames?.target?.percent)}% on target</button>)}
    </>}
  </section>
}
