import {CompetitionLab} from './CompetitionLab.tsx'
import {useEffect,useState,useRef} from 'react'
import {canTest} from './planPolicy.ts'
import {Receipt} from './Receipt.tsx'
import {utilization,type LabComparison} from './labComparison.ts'
import {evidence} from './evidence.ts'
import {desktopBridge} from '../platform/desktop.ts'
import type {RigGameProfile} from './gameProfiles.ts'
import type {LabCommand,LabState,LabRun} from './lab.ts'
import type {SystemAuditPowerPlan} from './systemAudit.ts'
import {TargetControl} from './TargetControl.tsx'
import {resolveDisplay,type Target} from './targets.ts'
import type {StudioDisplay} from '../studio/types.ts'

const api=desktopBridge.studio
const input='block w-full rounded border border-line bg-surface px-3 py-2 text-sm'
const button='rounded border border-line px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50'
type Props={detected?:string[];profiles:RigGameProfile[];save:(profiles:RigGameProfile[])=>Promise<boolean>;globalTarget:Target;globalDisplayId:string|null;displays:StudioDisplay[];focusRunId?:string}
export function Lab(props:Props){
  const [id,select]=useState('')
  const [focusError,focusFail]=useState('')
  useEffect(()=>{
    let live=true
    if(props.focusRunId)void api.labState().then(state=>{
      const run=state.runs.find(item=>item.id===props.focusRunId)
      if(live&&run)select(run.config.profileId)
    }).catch(()=>{if(live)focusFail('Unable to open this run. Reopen Optimization Lab and check local history.')})
    return ()=>{live=false}
  },[props.focusRunId])
  const p=props.profiles.find(v=>v.id===id)??props.profiles.find(v=>props.detected?.includes(v.id))??props.profiles[0]
  return <section className="grid gap-4">
    <h2 className="text-xl font-semibold">Optimization Lab</h2>
    {focusError&&<p role="alert">{focusError}</p>}
    <CompetitionLab/>
    {!p?<p>Create a game profile in Games to begin.</p>:<>
      <label>Game<select className={input} value={p.id} onChange={e=>select(e.target.value)}>{props.profiles.map(v=><option key={v.id} value={v.id}>{v.name}{props.detected?.includes(v.id)?" · Detected":" · Registered"}</option>)}</select></label>
      <Experiment key={p.id} {...props} profile={p}/>
    </>}
  </section>
}
function Experiment({profile:p,profiles,save,globalTarget,globalDisplayId,displays,focusRunId}:Props & {profile:RigGameProfile}){
  const [state,set]=useState<LabState>()
  const [plans,setPlans]=useState<SystemAuditPowerPlan[]>([])
  const [plan,choose]=useState('')
  const [duration,time]=useState(120)
  const [custom,setCustom]=useState(false)
  const [warmup,warm]=useState(20)
  const [objective,setObjective]=useState<Target>(p.target??globalTarget)
  const [displayId,setDisplayId]=useState<string|null>(p.displayId??globalDisplayId)
  const [conditions,edit]=useState(p.conditions??{version:'',graphics:'',cap:'',scenario:''})
  const [error,fail]=useState('')
  const [pending,waiting]=useState(false)
  const request=useRef(0)
  const focused=useRef('')
  useEffect(()=>{
    let open=true
    void api.scanSystemConfiguration().then(a=>{
      if(open)setPlans(a.availablePowerPlans.value?.filter(v=>!v.active && canTest(a.powerSource.value??'',v.name,v.trial))??[])
    }).catch(e=>{if(open)fail(String(e))})
    return ()=>{open=false}
  },[])
  useEffect(()=>{
    let open=true,running=false
    const refresh=async()=>{
      if(running||document.hidden)return
      const version=++request.current
      running=true
      try{const s=await api.labState();if(open&&version===request.current)set(s)}
      catch(e){if(open)fail(String(e))}
      finally{running=false}
    }
    void refresh()
    const timer=state?.busy||pending?setInterval(refresh,1500):undefined
    document.addEventListener('visibilitychange',refresh)
    return ()=>{open=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[Boolean(state?.busy||pending)])
  useEffect(()=>{
    if(!focusRunId||focused.current===focusRunId||!state?.runs.some(run=>run.id===focusRunId))return
    const row=document.getElementById(`lab-run-${focusRunId}`)
    if(row){focused.current=focusRunId;row.scrollIntoView({behavior:'instant',block:'center'})}
  },[focusRunId,state])
  async function send(cmd:LabCommand){
    fail('');waiting(true)
    try{await api.lab(cmd);request.current++;set(await api.labState())}catch(e){fail(String(e))}
    finally{waiting(false)}
  }
  const active=state?.progress
  const ready=!!state && !pending && !state.busy && p.collectFrames && JSON.stringify(p.conditions)===JSON.stringify(conditions)
    && Number.isInteger(duration) && duration>=30 && duration<=300 && Number.isInteger(warmup) && warmup>=5 && warmup<=120
  const runs=state?.runs.filter(r=>r.config.profileId===p.id).reverse()??[]
  const resolvedDisplay=resolveDisplay(displays,displayId)
  const history=runs.filter(r=>r.status==='accepted'&&r.frames&&r.config.objective===objective&&
    (objective!=='refresh'||r.config.target===resolvedDisplay.display?.refreshRate)&&JSON.stringify(r.config.conditions)===JSON.stringify(conditions))
  const latest=runs.find(r=>r.comparison)
  return <>
    <p className="text-sm text-muted">Use the same replay or manual route each time. Start the game first, then return to it during warm-up. Alternate baseline and one change. Only enable PresentMon where permitted.</p>
    <fieldset disabled={state?.busy} className="grid min-w-0 gap-3">
    <form className="grid gap-3 md:grid-cols-2" onSubmit={async e=>{
      e.preventDefault()
      const cleaned=Object.fromEntries(Object.entries(conditions).map(([key,value])=>[key,value.trim()])) as typeof conditions
      if(Object.values(cleaned).some(v=>!v)){fail('Complete all four game conditions.');return}
      edit(cleaned)
      const ok=await save(profiles.map(v=>v.id===p.id?{...p,conditions:cleaned,collectFrames:true}:v))
      fail(ok?'':'Could not save conditions.')
    }}>
      {(['version','graphics','cap','scenario'] as const).map((k,i)=><label key={k}>{['Game version','Graphics preset, resolution and scaling','Frame cap or uncapped','Benchmark or manual route and conditions'][i]}
        <input required maxLength={200} className={input} value={conditions[k]} onChange={e=>edit({...conditions,[k]:e.target.value})}/></label>)}
      <button className={button} disabled={state?.busy}>Save conditions and enable PresentMon</button>
    </form>
    <div className="grid gap-3 md:grid-cols-3">
      <label>Warm-up (5–120 s)<input className={input} type="number" min={5} max={120} value={warmup} onChange={e=>warm(+e.target.value)}/></label>
      <div><label>Benchmark duration<select className={input} disabled={state?.busy} value={custom?'custom':duration} onChange={e=>{
        const value=e.target.value
        setCustom(value==='custom')
        if(value!=='custom')time(Number(value))
      }}>
        {[30,60,120].map(seconds=><option key={seconds} value={seconds}>{seconds} seconds</option>)}
        <option value="custom">Custom</option>
      </select></label>
      {custom&&<label>Custom seconds (30–300)<input className={input} type="number" min={30} max={300} value={duration} onChange={e=>time(+e.target.value)}/></label>}</div>
      <label>Temporary change<select className={input} value={plan} onChange={e=>choose(e.target.value)}>
        <option value="">Baseline · current plan</option>{p.allowPlan!==false&&plans.map(v=><option key={v.guid} value={v.guid}>{v.name}</option>)}
      </select></label>
      <div><TargetControl target={objective} hz={resolvedDisplay.display?.refreshRate} save={target=>{if(target!==undefined)setObjective(target)}}/>
        <p>{history.length?history.length+' reviewed runs with these recorded settings and objective · '+Math.min(...history.map(r=>r.frames!.average)).toFixed(1)+'–'+Math.max(...history.map(r=>r.frames!.average)).toFixed(1)+' FPS. Hardware or workloads may differ.':'No reviewed measurements with these settings and objective.'} Achievability is uncertain.</p>
        <label>Display for this benchmark<select className={input} value={displayId??''} onChange={e=>setDisplayId(e.target.value||null)}><option value="">Automatic only for a single connected display</option>{displays.map(d=><option key={d.id} value={d.id}>{d.label} · {d.width}×{d.height} · {d.refreshRate||'unknown'} Hz{d.primary?' · Primary':''}</option>)}</select></label>
        <p className="text-xs text-muted">This objective is temporary and saved with each run. Comparisons require the same objective and display. The game window's monitor is not reliably exposed, so choose it explicitly when more than one display is connected.</p>
      </div>
    </div>
    {plan?<p className="text-sm">The selected plan is temporary. Review the native approval before starting. The Lab will verify the switch and attempt verified restoration after the run or cancellation.</p>:
      <p className="text-sm text-muted">Baseline uses the current settings. {p.allowPlan===false?'Plan testing is disabled for this profile.':plans.length?'For the second run, select a temporary change above.':'No eligible alternate plan is available right now.'}</p>}
    </fieldset>
    {active&&<section className="rounded-lg border border-line p-4">
      <div className="flex flex-wrap justify-between gap-2"><strong>{active.game} · {state.phase}</strong>
        <span>{state.phase==='Warming up'?state.remaining+' s warm-up left':active.seconds.toFixed(1)+' / '+active.duration+' s captured'}</span></div>
      <progress className="my-2 w-full" aria-label="Measured frame coverage" max={active.duration} value={active.seconds}/>
      <p>{active.frames.toLocaleString()} presentation intervals · {active.samples} hardware samples</p>
    </section>}
    <div className="flex flex-wrap items-center gap-3">
      <button className={button+' font-semibold'} disabled={!ready} onClick={()=>void send({profileId:p.id,plan:plan||null,duration,warmup,target:objective,displayId})}>{plan?'Review optimization and run':runs.length?'Repeat baseline':'Record baseline'}</button>
      {active&&<button className={button} onClick={()=>void send('cancel')}>Cancel and restore</button>}
      {state?.runs.some(r=>r.restoration==='conflict')&&<button className={button} onClick={()=>void send('retry')}>Retry verified restoration</button>}
      {!active&&<span role="status">{state?.phase}</span>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {latest?.comparison?<Comparison data={latest.comparison}/>:<div className="rounded-lg border border-line p-4">
      <h3 className="font-semibold">Insufficient evidence</h3>
      <p>Review and accept both a baseline and an optimized run. Repeat each at least three times to assess a difference.</p>
    </div>}
    <details><summary>Optimization Memory</summary>
    <p className="text-sm">One baseline per trial within 24 hours. Benefit requires three matched gains of at least 3% without material 1% low, P99 or target regression. Evidence expires after 30 days.</p>
    {[...new Set([...plans.map(v=>v.guid),...runs.flatMap(v=>v.plan?[v.plan.guid]:[])])].map(guid=>{
      const latest=runs[0]?.config
      const name=plans.find(v=>v.guid===guid)?.name??runs.find(v=>v.plan?.guid===guid)?.plan?.name
      const result=latest&&evidence(runs,{...latest,duration,warmup,conditions,goal:p.performanceGoal,target:p.target==='refresh'?latest.target:p.target??'uncapped'},guid,plans.some(v=>v.guid===guid))
      return <div key={guid} className="text-sm"><strong>{name} · {result?.status??'untested'}</strong>
        <p>{result?.pairs.length??0} pairs for last recorded hardware · {result?.reasons.join(', ')}</p>{result&&<Receipt result={result}/>}</div>
    })}
    </details>
    <h3 className="font-semibold">Benchmark history · {runs.length}</h3>
    {runs.map(r=><article id={`lab-run-${r.id}`} key={r.id} className="grid gap-2 rounded-lg border border-line p-3 text-sm">
      <strong>{new Date(r.at).toLocaleString()} · {r.plan?.name??'Baseline'} · {r.status}</strong>
      <p>Restoration {r.restoration} · {r.detail}</p>
      <p>Objective: {r.config.objective??'legacy/unavailable'} · Display {r.config.targetDisplayId??'not selected'} · {r.config.targetRefreshRate??'unknown'} Hz</p>
      {r.objectiveEvaluation&&<p>{r.objectiveEvaluation.message} · Measurement quality: {r.measurement?.quality??r.frames?.quality??'unavailable'} · {r.measurement?.coveragePercent.toFixed(1)??r.frames?.coveragePercent.toFixed(1)??'—'}% coverage</p>}
      <RunMetrics run={r}/>
      {r.comparison&&r!==latest&&<details><summary>Saved comparison</summary><Comparison data={r.comparison}/></details>}
      {r.status==='review'&&<div className="flex flex-wrap gap-2"><p>Verify identical settings and uninterrupted gameplay without menus, loading or focus loss.</p>
        <button className={button} onClick={()=>void send({review:r.id,accept:true})}>Confirm clean run</button>
        <button className={button} onClick={()=>void send({review:r.id,accept:false})}>Exclude run</button></div>}
      <details><summary>Configuration snapshot</summary><dl>{Object.entries(r.config).map(([key,v])=><div className="break-words" key={key}><dt className="font-semibold">{key}</dt><dd>{typeof v==='object'?JSON.stringify(v):v}</dd></div>)}</dl></details>
    </article>)}
  </>
}
function RunMetrics({run}:{run:LabRun}){
  const f=run.frames
  if(!f)return run.measurement?<p>Measurement quality {run.measurement.quality} · valid {fmt(run.measurement.validDurationSeconds)} / {fmt(run.measurement.expectedDurationSeconds)} s · coverage {fmt(run.measurement.coveragePercent)}% · invalid samples {run.measurement.invalidSamples} · interruptions {run.measurement.interruptions} · {run.measurement.sampleSufficiency} samples</p>:null
  const sample=run.samples[0]
  return <><p>{run.objectiveEvaluation?.message} · {f.target&&<>Within target {f.target.percent.toFixed(1)}% · </>}{f.count} intervals · {f.average.toFixed(1)} FPS · 1% / 0.1% lows {fmt(f.low1)} / {fmt(f.low01)} · SD {f.deviation.toFixed(2)} ms · {f.stutters} over 50 ms</p>
  <p>Valid {fmt(run.measurement?.validDurationSeconds??f.validDurationSeconds)} / {fmt(run.measurement?.expectedDurationSeconds??f.expectedDurationSeconds)} s · coverage {fmt(run.measurement?.coveragePercent??f.coveragePercent)}% · invalid samples {run.measurement?.invalidSamples??f.invalidSamples} · interruptions {run.measurement?.interruptions??f.interruptions} · sufficiency {run.measurement?.sampleSufficiency??f.sampleSufficiency} · quality {run.measurement?.quality??f.quality}</p>
  <p>P50 / P95 / P99 · {fmt(f.p50)} / {fmt(f.p95)} / {fmt(f.p99)} ms</p>
  <p>CPU {fmt(sample?.cpuPercent)}% · GPU {fmt(sample?.gpuPercent)}% · RAM {fmt(utilization(sample,'memory'))}% · VRAM {fmt(utilization(sample,'vram'))}%</p>
  <p>APX Electron · {fmt(sample?.appCpu)}% CPU · {fmt(sample?.appMemory==null?null:sample.appMemory/1048576)} MiB (external collectors excluded)</p>
  {!!f.events.length&&<p>Recent stutter intervals · {f.events.join(', ')}</p>}</>
}

function fmt(value?:number|null){
  return value!=null && Number.isFinite(value)?value.toFixed(2):'—'
}
function Comparison({data}:{data:LabComparison}){
  return <section className="grid gap-3 rounded-lg border border-line bg-surface p-4">
    <header>
      <p className="text-xs text-muted">Saved comparison · {new Date(data.at).toLocaleString()} · {data.action}</p>
      <h3 className="text-lg font-semibold">{data.outcome}</h3>
      <p>{data.pairs.length} independent pairs · {data.reasons.join(' · ')}</p>
      {data.objective&&<p>Objective {typeof data.objective==='number'?`${data.objective} FPS`:data.objective} · baseline: {data.baselineEvaluation?.message??'not evaluated'} · optimized: {data.optimizedEvaluation?.message??'not evaluated'}</p>}
    </header>
    {data.pairs.length>0&&<>
      <p>Mean FPS change {fmt(data.mean)}% · paired standard deviation {fmt(data.deviation)} percentage points</p>
      {data.margin!=null&&<p>Conservative uncertainty margin ±{fmt(data.margin)} points · comparison band ±2%</p>}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums">
        <thead><tr>{['Mean per run','Baseline','Optimized','Change'].map(h=><th key={h} className="py-2">{h}</th>)}</tr></thead>
        <tbody>{data.metrics.map(m=><tr key={m.label} className="border-t border-line"><th className="py-1 font-normal">{m.label}</th>
          <td>{fmt(m.base)}</td><td>{fmt(m.test)}</td><td>{fmt(m.difference)}</td></tr>)}</tbody>
      </table></div>
      <p className="text-xs text-muted">Application presentations only. Lower frame times are preferable. A dash means unavailable. Electron totals exclude external workers. Other workloads can affect these measurements.</p>
    </>}
  </section>
}
