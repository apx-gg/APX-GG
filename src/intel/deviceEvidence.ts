import {label,type RecordCard} from './ecosystem.ts'
import {measurements,type PerformanceReceipt} from '../rig/performanceReceipt.ts'
import type {StudioRecordingFile,StudioSystemInfo,StudioRuntime} from '../studio/types.ts'
import type {OptimizationMemoryRecord} from '../rig/optimizationMemory.ts'
import type {Snapshot} from '../rig/drivers.ts'
export function receiptCard(r:PerformanceReceipt):RecordCard{
 const f=r.frames,m=r.context.machine,c=r.comparison
 const machine=[label(m?.cpu),...(m?.gpu??[]).slice(0,3).map(label),label(m?.memory),...(m?.displays??[]).slice(0,3).map(label),label(m?.power)]
 const cond=m?.conditions as Record<string,unknown>|undefined
 const conditions=['version','graphics','cap','scenario'].map(k=>k+' '+label(cond?.[k]))
 const quality=!!(f&&(r.source!=='Lab'||r.state==='accepted'&&f.count>=1000)&&!r.partial&&r.end&&r.end>r.start&&f.count>=100&&f.coveragePercent>=98&&f.coveragePercent<=100&&f.invalidSamples===0&&f.interruptions===0&&Number.isFinite(f.average)&&f.average!>0)
 const numbers=Object.entries(measurements(r)).filter(([k,v])=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&(!k.includes('%')||k.includes('FPS')||v<=100))
 const lines=[label(r.game)+' · '+r.source+' · '+label(r.state)+' · '+(r.end&&r.end>r.start?label((r.end-r.start)/1000)+' seconds':'Duration unavailable'),
 'Hardware (CPU, GPU, memory, display, power) · '+machine.join(' · '),conditions.join(' · '),
 'Objective '+label(r.objective)+' · Restoration '+label(r.restoration),
 ...r.actions.slice(0,4).map(a=>label(a.name)+' · '+label(a.result)+' · restore '+label(a.restoration)),
 quality?numbers.map(([k,v])=>k+' '+label(v)).join(' · '):'Incomplete or interrupted sample. No FPS or target conclusion.',
 ...r.events?.slice(-4).filter(e=>e.at>=r.start&&e.at<=(r.end??0)).map(e=>'Frame Guard · '+new Date(e.at).toLocaleString()+' · '+label(e.kind)+' · '+label(e.ms)+' ms · '+label(e.quality))??[]]
 const complete=!!m?.cpu&&!!m.gpu?.length&&!!m.displays?.length&&!!m.memory&&!machine.includes('unavailable')&&conditions.every(v=>!v.endsWith('unavailable'))&&r.objective!=null
 const config=complete?JSON.stringify([machine,conditions,r.objective,f?.target?.budget,r.context.workloads.map(label)]):undefined
 const t=f?.target?.percent,g=f?.guard?.total
 const signals={game:label(r.game),target:quality&&f?.target?.budget&&f.target.budget>0&&t!=null&&t>=0&&t<=100?t:undefined,guard:quality&&g!=null&&Number.isSafeInteger(g)&&g>=0?g:undefined}
 const card:RecordCard={signals,kind:'Performance Receipt',at:r.start,end:r.end,game:label(r.game),profile:r.profile,receipt:r.id,quality,config,fps:quality?f?.average??undefined:undefined,session:r.session,domain:'Rig',lines}
 if(r.source==='Lab'&&r.state==='accepted'&&quality&&f!.count>=1000&&config&&c&&c.pairs.length>=3&&c.pairs.length<=100&&new Set(c.pairs.flatMap(p=>[p.baseline,p.optimized])).size===2*c.pairs.length&&
 c.margin!=null&&c.deviation!=null&&c.mean!=null&&[c.mean,c.deviation,c.margin].every(Number.isFinite)&&c.margin>=0&&c.deviation>=0&&
 ['Measurable improvement','No clear difference','Performance regression'].includes(c.outcome)&&
 (c.outcome!=='Measurable improvement'||c.mean-c.margin>2)&&(c.outcome!=='Performance regression'||c.mean+c.margin< -2)){
  card.pair={ids:c.pairs.map(p=>['lab/'+p.baseline,'lab/'+p.optimized]),summary:'Historical Lab verdict · '+c.outcome+' · '+label(c.action)+' · '+c.pairs.length+' pairs · mean change '+label(c.mean)+'% · SD '+label(c.deviation)+' · margin ±'+label(c.margin)+' pp. Applies only to the recorded configuration.'}
 }
 return card
}
export function hardwareCard(s:StudioSystemInfo):RecordCard{
 return {kind:'Hardware inventory',at:s.hardwareInventoryReadAt??Date.now(),lines:[
 'CPU '+label(s.cpuModel)+' · logical cores '+label(s.logicalCores),
 'Installed memory (GiB) '+label(s.memoryTotalBytes==null?null:s.memoryTotalBytes/1073741824),
 ...(s.gpuAdapters??[]).slice(0,4).map(g=>'GPU '+label(g.name)+' · driver '+label(g.driver)),
 ...s.displays.slice(0,4).map(d=>label(d.width)+' × '+label(d.height)+' · '+label(d.refreshRate)+' Hz'),
 s.hardwareInventoryReadAt?'Cached inventory time':'Inventory time unknown · timestamp is selection time']}
}
export function runtimeCard(s:StudioRuntime):RecordCard{
 const n=s.nativeTelemetry,c=s.compatibilityTelemetry
 const drops=s.backend==='native'?n?.poolDrops:s.backend==='chromium'?c?.captureFrameDrops:undefined
 return {signals:{drops:drops!=null&&drops>=0&&Number.isSafeInteger(drops)?drops:undefined},kind:'Studio readiness',at:Date.now(),lines:['Engine '+(s.engineAvailable?'available':'unavailable')+' · '+label(s.recordingState)+' · source '+(s.sourceSelected?'selected':'not selected'),
 'Backend '+label(s.backend)+' · cached capture FPS '+label(s.backend==='native'?n?.captureFps:c?.captureFps),
 s.backend==='native'?'Frame pool drops '+label(n?.poolDrops)+' · repeated '+label(n?.repeatedFrames):'Capture frame drops '+label(c?.captureFrameDrops),
 'Selection time only. Runtime counts cannot be attributed to a saved recording.']}
}
export function recordingCard(r:StudioRecordingFile):RecordCard{
 const marks=r.highlights.filter(x=>Number.isFinite(x)&&x>=0&&(r.durationSeconds==null||x<=r.durationSeconds)&&!r.unavailableHighlights?.includes(x))
 const dims=r.localFile
 return {signals:{markers:marks.length},kind:'Recording metadata',at:Date.parse(r.modifiedAt),domain:'Studio',session:r.captureSessionId,lines:[
 label(r.name)+' · '+label(r.status)+' · duration '+label(r.durationSeconds!=null&&r.durationSeconds>0?r.durationSeconds:null)+' seconds',
 'Available markers '+marks.length+' · offsets (s) '+marks.slice(0,20).map(label).join(', '),
 'Resolution '+label(dims?.width)+' × '+label(dims?.height)+' · dropped frames unavailable']}
}
export function driverCard(s:Snapshot):RecordCard{
 return {kind:'Driver inventory',at:s.checked??s.at,lines:s.devices.filter(d=>d.group==='Graphics'||d.group==='DISPLAY').slice(0,4).map(d=>label(d.provider)+' · '+label(d.version)+' · signature '+(d.signed==null?'unavailable':d.signed?'signed':'unsigned'))}
}
export function memoryCard(r:OptimizationMemoryRecord):RecordCard{
 return {kind:'Optimization Memory',game:label(r.game),at:r.lastValidatedAt??r.createdAt,lines:[label(r.game)+' · '+label(r.action.name)+' · objective '+label(r.objective),
 'Historical eligibility '+(r.comparisonEligible?'eligible':'ineligible')+' · '+label(r.confidence)+' confidence · restoration '+label(r.restorationOutcome),
 'Baseline coverage '+label(r.measurementCoverage.baseline)+' · optimized '+label(r.measurementCoverage.optimized)+' · variability '+label(r.runToRunVariability)+' · inspect paired receipts before drawing conclusions.']}
}
