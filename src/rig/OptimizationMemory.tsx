import {AttachEvidence} from '../intel/AttachEvidence.tsx'
import {memoryCard} from '../intel/deviceEvidence.ts'
import { useEffect, useMemo, useState } from 'react'
import { desktopBridge } from '../platform/desktop.ts'
import { sanitizeOptimizationMemoryForExport, type OptimizationMemoryRecord, type OptimizationMemorySnapshot } from './optimizationMemory.ts'

type Props = { contexts?:{run:string;session?:import('./gameBoost.ts').RigGameSession}[]; advanced: boolean; onOpenLab: (runId?: string) => void }
const select = 'rounded border border-line bg-surface px-3 py-2 text-sm'
const button = 'rounded border border-line px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50'
const pct = (value:number|null) => value == null ? 'Unavailable' : `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`
const objectiveName = (value:OptimizationMemoryRecord['objective']) => typeof value === 'number' ? `${value} FPS` : value === 'refresh' ? 'Monitor refresh rate' : value === 'uncapped' ? 'Uncapped' : value === 'consistency' ? 'Frame-time consistency' : value === 'efficiency' ? 'Power efficiency' : value === 'balanced' ? 'Balanced' : 'Unknown'
const summary = (record:OptimizationMemoryRecord) => ({
  'untested': 'This change has not been evaluated yet.',
  'collecting evidence': 'More matched benchmark runs are needed before APX can draw a conclusion.',
  'beneficial': 'Repeated comparable runs met this objective without meaningful measured regressions.',
  'no clear difference': 'Comparable runs did not show a consistent meaningful change.',
  'performance regression': 'Repeated comparable runs showed a regression. Review this evidence before repeating the change.',
  'insufficient evidence': 'There is not enough valid, comparable measurement data to assess this change.',
  'unsupported': 'This action is not supported by the current system configuration.',
  'requires revalidation': 'Relevant system or objective settings changed; historical evidence is retained but is no longer current.',
})[record.classification]

export function OptimizationMemory({ contexts,advanced, onOpenLab }:Props) {
  const [snapshot,setSnapshot]=useState<OptimizationMemorySnapshot>()
  const [game,setGame]=useState('all')
  const [objective,setObjective]=useState('all')
  const [action,setAction]=useState('all')
  const [classification,setClassification]=useState('all')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{let live=true;void desktopBridge.studio.getRigOptimizationMemory().then(value=>{if(live)setSnapshot(value)}).catch(cause=>{if(live)setError(cause instanceof Error?cause.message:'Optimization Memory is unavailable.')});return()=>{live=false}},[])
  const records=snapshot?.records??[]
  const filtered=useMemo(()=>records.filter(record=>(game==='all'||record.game===game)&&(objective==='all'||String(record.objective)===objective)&&(action==='all'||record.action.id===action)&&(classification==='all'||record.classification===classification)),[records,game,objective,action,classification])
  async function remove(id:string){setBusy(true);setError('');try{setSnapshot(await desktopBridge.studio.removeRigOptimizationMemory(id))}catch(cause){setError(cause instanceof Error?cause.message:'Could not remove evidence.')}finally{setBusy(false)}}
  async function clear(){if(!window.confirm('Clear all local Optimization Memory evidence? Original Optimization Lab runs will be preserved.'))return;setBusy(true);setError('');try{setSnapshot(await desktopBridge.studio.clearRigOptimizationMemory())}catch(cause){setError(cause instanceof Error?cause.message:'Could not clear evidence.')}finally{setBusy(false)}}
  function exportReport(){if(!snapshot)return;const blob=new Blob([JSON.stringify({schemaVersion:snapshot.schemaVersion,exportedAt:new Date().toISOString(),records:sanitizeOptimizationMemoryForExport(snapshot)},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`APX-Optimization-Memory-${new Date().toISOString().slice(0,10)}.json`;link.click();URL.revokeObjectURL(url)}
  const games=[...new Set(records.map(record=>record.game))].sort((a,b)=>a.localeCompare(b))
  const actions=[...new Map(records.map(record=>[record.action.id,record.action])).values()].sort((a,b)=>a.name.localeCompare(b.name))
  return <section className="grid gap-4" aria-labelledby="optimization-memory-heading">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="optimization-memory-heading" className="text-xl font-semibold">Optimization Memory</h2><p className="text-sm text-muted">Local benchmark evidence for the games, objectives and supported changes you have tested. APX does not apply changes from this page.</p></div>
      <div className="flex flex-wrap gap-2"><button className={button} type="button" disabled={!records.length||busy} onClick={exportReport}>Export sanitized report</button><button className={button} type="button" disabled={!records.length||busy} onClick={()=>void clear()}>Clear history</button></div></header>
    {!desktopBridge.isAvailable?<p>This workspace is available in APX Desktop.</p>:!snapshot?<p role="status">Loading saved evidence…</p>:<>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label>Game<select className={select} value={game} onChange={event=>setGame(event.target.value)}><option value="all">All games</option>{games.map(value=><option key={value}>{value}</option>)}</select></label>
        <label>Objective<select className={select} value={objective} onChange={event=>setObjective(event.target.value)}><option value="all">All objectives</option>{[...new Set(records.map(record=>record.objective))].map(value=><option key={String(value)} value={String(value)}>{objectiveName(value)}</option>)}</select></label>
        <label>Optimization action<select className={select} value={action} onChange={event=>setAction(event.target.value)}><option value="all">All actions</option>{actions.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></label>
        <label>Evidence status<select className={select} value={classification} onChange={event=>setClassification(event.target.value)}><option value="all">All statuses</option>{[...new Set(records.map(record=>record.classification))].map(value=><option key={value}>{value}</option>)}</select></label>
      </div>
      {filtered.length?<div className="grid gap-3">{filtered.map(record=><article key={record.id} className="grid gap-3 rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{record.game} · {record.action.name}</h3><AttachEvidence module="My Rig" read={()=>memoryCard(record)}/><p className="text-sm text-muted">{objectiveName(record.objective)} · {record.classification} · {record.lastValidatedAt?`Validated ${new Date(record.lastValidatedAt).toLocaleDateString()}`:'Not validated'}</p></div><button type="button" className={button} disabled={busy} onClick={()=>void remove(record.id)}>Delete evidence</button></div>
        <p className="text-sm">{summary(record)}</p>
        <div className="grid gap-2 text-sm sm:grid-cols-3"><span>Comparable pairs: {record.baselineRunIds.length}</span><span>Confidence: {record.confidence}</span><span>Restoration: {record.restorationOutcome}</span></div>
        <p className="text-sm">Average FPS {pct(record.observed.averageFpsChange)} · 1% low {pct(record.observed.onePercentLowChange)} · P99 {pct(record.observed.p99Change)} · Objective attainment {pct(record.observed.targetAchievementChange)}</p>
        {advanced&&<details><summary>Benchmark evidence and limitations</summary><div className="mt-2 grid gap-2 text-sm"><p>Fingerprint schema v{record.fingerprintVersion} · {JSON.stringify(record.fingerprint)}</p><p>Coverage — baseline {record.measurementCoverage.baseline?.toFixed(1)??'Unavailable'}%, optimized {record.measurementCoverage.optimized?.toFixed(1)??'Unavailable'}%</p><p>Measurement quality — baseline {record.measurementQuality.baseline.join(', ')||'Unavailable'}; optimized {record.measurementQuality.optimized.join(', ')||'Unavailable'}</p><p>{record.eligibilityReasons.join(' · ')||'No eligibility warnings recorded.'}</p><p>Run-to-run FPS variability: {record.runToRunVariability==null?'Unavailable':`${record.runToRunVariability.toFixed(2)}%`} · FPS per watt: {pct(record.observed.fpsPerWattChange)}</p><p>Original Lab run IDs: {record.baselineRunIds.join(', ')||'None'} · modified run IDs: {record.optimizedRunIds.join(', ')||'None'}</p></div></details>}
        {contexts?.map(({run,session})=>session&&[...record.baselineRunIds,...record.optimizedRunIds].includes(run)&&<p key={session.id}>Linked Frame Guard session · {new Date(session.startedAt).toLocaleString()} · {session.report?.frames?.guard?.total??0} events · uncontrolled gameplay excluded from evidence</p>)}
        {record.baselineRunIds[0]&&<button type="button" className={`${button} justify-self-start`} onClick={()=>onOpenLab(record.baselineRunIds[0])}>Open original Optimization Lab results</button>}
      </article>)}</div>:<div className="rounded-lg border border-line p-5"><h3 className="font-semibold">{records.length?'No evidence matches these filters.':'No saved evidence yet.'}</h3><p className="text-sm text-muted">Complete and review eligible Optimization Lab runs to build local evidence. Original Lab history remains available independently.</p><button type="button" className={`${button} mt-3`} onClick={()=>onOpenLab()}>Open Optimization Lab</button></div>}
      <p className="text-xs text-muted">Evidence stays on this device. Export omits local profile IDs, run IDs and monitor identifiers. Changing relevant hardware, driver, game, display, graphics conditions or objective requires revalidation while retaining history.</p>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
