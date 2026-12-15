import {useState} from 'react'
import {modes,registry,type Decision,type EngineCommand} from './decision.ts'
import type {RigGameBoostSnapshot} from './gameBoost.ts'
import type {RigGameProfile} from './gameProfiles.ts'
import type {Target} from './targets.ts'

const field='rounded-lg border border-line bg-surface px-3 py-2 text-sm'
const card='grid gap-3 rounded-xl border border-line p-4'
const when=(at:number)=>new Date(at).toLocaleString()
export function DecisionHistory({history,open}:{history:Decision[];open?:(id?:string)=>void}){
  return <details className={card}><summary>Decision history · {history.length}</summary>
    {[...history].reverse().map((d,i)=><article key={i} className="grid gap-1 border-b border-line py-3">
      <b>{d.phase} · {d.mode}</b>
      <small>{when(d.at)} · {d.authorized?'Execution authorized':'No execution approval recorded'} {d.action&&'· '+d.action}</small>
      <p>{d.reason}</p>
      {d.measuredAt&&<p>Telemetry sampled {when(d.measuredAt)}</p>}
      {d.guardAt&&<p>Frame Guard event {when(d.guardAt)}</p>}
      {d.checks?.length?<p>Checked · {d.checks.join(' · ')}</p>:null}
      {d.rejected?.map((reason,n)=><p key={n}>Excluded · {reason}</p>)}
      {d.memory&&<small>Optimization Memory · {d.memory}</small>}
      {d.runs?.length?<div className="flex flex-wrap gap-2">{d.runs.map((id,j)=><button key={id} className={field} onClick={()=>open?.(id)}>Lab run {j+1}</button>)}</div>:null}
    </article>)}
  </details>
}
export function AdaptiveWorkspace({snapshot,profiles,objective,advanced,change,review,stop,open,openMemory}:{
  snapshot?:RigGameBoostSnapshot;profiles:RigGameProfile[];objective:Target;advanced:boolean;change:(c:EngineCommand)=>Promise<void>
  review:(id:string)=>void;stop:(id:string)=>void;open?:(id?:string)=>void;openMemory?:()=>void
}){
  const [pending,setPending]=useState(false),[error,setError]=useState('')
  async function update(command:EngineCommand){
    setPending(true);setError('')
    try{await change(command)}catch{setError('Could not save this control. Verify the current mode before continuing.')}
    finally{setPending(false)}
  }
  const engine=snapshot?.engine
  if(!engine||!snapshot)return <p>Adaptive Performance requires the desktop engine.</p>
  const live=snapshot.sessions.filter(s=>!s.endedAt)
  const recovery=snapshot.sessions.find(s=>s.state==='recovery-required')
  const current=recovery??live[0],report=current?.report,decision=report?.decisions?.at(-1)
  const target=report?.objective?.target??profiles.find(p=>p.id===current?.profileId)?.target??objective
  const active=current?.state==='boost-active'
  const warning=report?.decisions?.findLast(d=>d.guardAt)
  const next=recovery?'Review the original transaction and external settings.':active?'Continue monitoring or review restoration.':
    !current?'Launch a registered game with PresentMon enabled.':engine.disabled?'Re-enable the engine only when ready.':
    engine.mode==='Observe'?'Review measurements or select Recommend for evidence-backed suggestions.':
    decision?.phase==='Awaiting authorization'?'Review the proposal and its supporting trials before approving.':
    'Keep the current configuration. Test eligible plans with matched baseline runs in Optimization Lab.'
  return <section className="grid gap-4 text-sm">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Adaptive Performance</h2>
      <button className={field+' text-red-400'} disabled={pending&&engine.disabled} onClick={()=>void update({disabled:!engine.disabled})}>
        {engine.disabled?'Re-enable engine':'Emergency disable'}</button>
    </header>
    {error&&<p role="alert">{error}</p>}
    <div className={card}>
      <div className="flex flex-wrap gap-2">{modes.map(mode=><button key={mode} disabled={pending||engine.disabled} aria-pressed={mode===engine.mode}
        className={field+(mode===engine.mode?' ring-2 ring-red-500':'')} onClick={()=>void update({mode})}>{mode}</button>)}</div>
      <p>{engine.disabled?'New engine changes are disabled and saved approvals revoked.':
        engine.mode==='Observe'?'Observation only. The engine cannot apply changes.':engine.mode==='Recommend'?'Every change requires your explicit approval.':
        'Only previously authorized exact transitions with fresh evidence can run automatically.'}</p>
      <small>Emergency disable blocks new engine changes and clears grants. Existing temporary plans remain eligible for verified restoration. Independent manual Lab controls are separate.</small>
    </div>
    <section className={card}>
      <p>{current?.gameName??'Global default'} · {typeof target==='number'?target+' FPS':target} · {report?.objectiveEvaluation?.message}</p>
      <h3 className="text-lg font-semibold">{recovery?'Recovery required':live.length>1?'Multiple games detected':!current?'Waiting for game':decision?.phase??'Collecting evidence'}</h3>
      <p>{decision?.reason??'No current recommendation.'}</p>
      {decision?.action&&<p>Evaluated plan · {decision.action}</p>}
      <p>Verified adjustment · {report?.plan??'None recorded'} · restoration {current?.restoreStatus??'not required'}</p>
      <strong>{next}</strong>
      {warning&&<p role="status">{warning.reason}</p>}
      <div className="flex flex-wrap gap-2">
        {current&&!recovery&&live.length===1&&!active&&['game-detected','monitoring'].includes(current.state)&&!engine.disabled&&engine.mode!=='Observe'&&
          <button className={field} onClick={()=>review(current.profileId)}>Review Game Boost</button>}
        {active&&current&&<details><summary>Review restoration</summary>
          <p>End this session and request verified restoration of the original plan. External changes can block restoration.</p>
          <button className={field} onClick={()=>stop(current.profileId)}>Stop session and restore</button></details>}
        <button className={field} onClick={()=>open?.()}>Test in Optimization Lab</button>
        <button className={field} onClick={()=>openMemory?.()}>Review Optimization Memory</button>
      </div>
    </section>
    {advanced&&<>
      <section className={card}><h3 className="font-semibold">Authorizations</h3>
        <p>Enable automatic monitoring for the game, then grant permission in the native action review. Consent expires after 30 days and remains conditional on matching evidence, hardware, game, objective and plans.</p>
        {engine.grants.length===0&&<p>No saved authorization.</p>}
        {engine.grants.map(g=><div key={g.profile}>{profiles.find(p=>p.id===g.profile)?.name??g.profile} · {g.plan} · expires {when(g.expires)} <button className={field} onClick={()=>void update({revoke:g.profile})}>Revoke</button></div>)}
        {engine.cooldown>Date.now()&&<p>Cooldown through {when(engine.cooldown)}</p>}
      </section>
      <section className={card}><h3 className="font-semibold">Action registry</h3>
        {[...registry.values()].map(a=><details key={a.id}><summary>{a.id} · v{a.version}</summary>
          {Object.entries(a).map(([k,v])=><p key={k}><b>{k}</b> · {typeof v==='boolean'?(v?'Eligible with evidence':'Manual only'):v}</p>)}</details>)}
        <p>Registered actions still require current eligibility. Last check {decision?when(decision.at):'unavailable'}. Hardware is rechecked before execution.</p>
      </section>
      {snapshot.sessions.slice(-8).reverse().map(s=><section key={s.id} className="grid gap-2">
        <h3>{s.gameName} · {when(s.startedAt)} · {s.state} · restoration {s.restoreStatus}</h3>
        {s.report?.actions?.map(a=><p key={a.id}>{a.original} → {a.requested} · {a.permission} · {a.result} · restoration {a.restoration??'pending or unavailable'}</p>)}
        <DecisionHistory history={s.report?.decisions??[]} open={open}/>
      </section>)}
    </>}
  </section>
}
