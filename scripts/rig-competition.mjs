import {mkdir,readFile,stat,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {fields,modes,frames,telemetry,summarize,validate,order} from '../src/rig/competition.ts'

const root=resolve(fileURLToPath(new URL('../rig-benchmarks/',import.meta.url)))
const hash=data=>createHash('sha256').update(data).digest('hex')
const canonical=o=>JSON.stringify(o,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x.localeCompare(y))):v)
const check=(ok,reason)=>{if(!ok)throw Error(reason)}
async function load(file,limit=2e6){
 check((await stat(file)).size<=limit,'File exceeds size limit')
 const bytes=await readFile(file)
 return bytes.toString(bytes[1]===0||bytes[0]===255?'utf16le':'utf8').replace(/^\uFEFF/,'')
}
const json=async path=>JSON.parse(await load(path))
const save=(path,data)=>writeFile(path,JSON.stringify(data,null,2),{flag:'wx'})
export function verify(meta,pre,post,review,c,mode,block){
 validate(c)
 check(meta.schema===1&&meta.mode===mode&&meta.block===block&&meta.control===false&&Array.isArray(meta.reject)&&!meta.reject.length,'Interrupted, wrong mode or synthetic capture')
 check(meta.seconds===c.seconds&&meta.warmup===c.warmup&&meta.scenario===c.scenario&&canonical(pre.conditions)===canonical(c),'Conditions changed')
 check(meta.machine?.cpu?.length&&meta.machine.ram>0&&meta.machine.video?.some(g=>g.CurrentHorizontalResolution>0&&g.CurrentVerticalResolution>0&&g.CurrentRefreshRate>0),'Incomplete display or hardware snapshot')
 check(meta.machine?.video?.length&&meta.machine.video.every(g=>g.DriverVersion)&&canonical(pre.machine)===canonical(meta.machine)&&canonical(meta.machine)===canonical(post.machine),'Machine, driver or display changed')
 check(!!pre.plan&&post.plan===pre.plan,'Restoration failed or external configuration conflict')
 check(meta.plan&&meta.plan===meta.finalPlan&&meta.startPlan===meta.endPlan,'Power policy changed during capture')
 const start=Date.parse(meta.captureStart),end=Date.parse(meta.captureEnd)
 check(Date.parse(pre.utc)<=start&&end<=Date.parse(post.utc)&&end-start>=(c.seconds-.5)*1000&&end-start<=(c.seconds+10)*1000,'Invalid capture chronology')
 check(['gameplayOnly','modeVerified','settingsMatched','noOtherEngine','foregroundConfirmed','restorationChecked'].every(k=>review[k]===true),'Pending or failed manual review')
 check(typeof review.actions==='string'&&review.actions.trim(),'Record the actions, including none')
 const external=['closed','windows','cortex'].includes(mode)
 check(external?meta.apxPid===0:Number.isSafeInteger(meta.apxPid)&&meta.apxPid>0,'APX process state mismatch')
 if(meta.plan!==pre.plan)check(['boost','adaptive','cortex'].includes(mode)&&review.approved===true&&review.verified===true&&review.actions.toLowerCase().trim()!=='none','Unapproved or unverified configuration change')
 if(review.actions.trim().toLowerCase()!=='none')check(review.approved===true&&review.verified===true,'Approval and verification missing')
 const required={voice:['voice'],recording:['recording','finalization'],replay:['replay'],combined:['voice','recording','replay','finalization']}[mode]??[]
 check(required.every(k=>review.continuity?.[k]==='pass')&&!Object.values(review.continuity??{}).includes('fail'),'Protected workload failed or unreviewed')
 check(typeof review.continuity==='object'&&review.continuity!==null&&!Array.isArray(review.continuity),'Continuity review unavailable')
 check(review.windowsGameMode===(mode==='windows'),'Confirm Windows Game Mode is isolated')
 check(meta.gameMode&&((meta.gameMode.enabled==null)||(meta.gameMode.enabled===(mode==='windows'?1:0))),'Game Mode conflict')
 check(!meta.apxFeed||['adaptive','boost','monitor'].includes(mode),'Unexpected APX frame collector')
 if(mode==='adaptive')check(meta.apxFeed>0,'Missing adaptive feed')
 check(meta.provider&&meta.game&&meta.game.toLowerCase()!=='rigtimingcontrol','Provider or game unavailable')
 const drops=review.droppedFrames
 check(drops===null||(['recording','combined'].includes(mode)&&Number.isSafeInteger(drops)&&drops>=0&&review.dropSource?.trim()),'Recording counter needs a source')
 const identity=canonical([meta.game,meta.gameFileVersion??null,meta.machine,meta.provider,pre.plan,c])
 return {start,end,identity}
}
export async function report(dir){
 const conditions=validate(await json(join(dir,'conditions.json')))
 const runs=[],excluded=[]
 for(let block=1;block<=conditions.blocks;block++)for(const mode of order(conditions.candidate,block)){
  const path=join(dir,'run-'+block+'-'+mode)
  const record={mode,block}
  try{
   for(const key of ['before','meta','after','review'])record[key]=await json(join(path,key+'.json'))
   const {meta,review}=record
   const identity=verify(meta,record.before,record.after,review,conditions,mode,block)
   const csv=await load(join(path,'frames.csv'),128*1024*1024)
   const metrics={...frames(csv,meta.game,meta.gamePid,conditions),...telemetry(await json(join(path,'telemetry.json')),conditions.seconds),drops:review.droppedFrames}
   runs.push({...record,variant:canonical([meta.plan,!!meta.apxFeed,meta.gameMode,review.actions]),...identity,hash:hash(csv),plan:meta.plan,metrics})
  }catch(e){excluded.push({...record,reason:e.code==='ENOENT'?'Missing capture, review or post-run observation':e.message})}
 }
 const summary=summarize(runs,conditions)
 return {schema:'apx-competition-v1',at:Date.now(),conditions,runs,excluded,summary,
  limitations:['Application presents only. No input latency measurement.','Scene, background tasks, engine isolation, workload continuity and mode are operator reviewed.',
   'Only active Windows power plan and policy restoration are checked automatically. Review other changes separately.',
   'Collector tree includes PowerShell and PresentMon. Shared working sets may overlap. Short-lived helpers, system services and kernel overhead may be missed.',
   'GPU metrics use NVIDIA adapter 0 when available. Recording drops require an independent counter. No causal inference.']}
}
if(import.meta.main){
 const [action,name,candidate]=process.argv.slice(2)
 check(name&&/^[A-Za-z0-9_-]{1,48}$/.test(name),'Specify a local study name')
 const dir=join(root,name)
 if(action==='init'){
  check(modes.includes(candidate)&&candidate!=='closed','Choose one candidate from '+modes.slice(1).join(', '))
  await mkdir(dir,{recursive:true})
  const c={candidate,blocks:4,seconds:60,warmup:30,target:240,...Object.fromEntries(fields.map(k=>[k,'']))}
  await save(join(dir,'conditions.json'),c)
  console.log('Complete',join(dir,'conditions.json'))
  for(let i=1;i<=c.blocks;i++)console.log(i,order(candidate,i).join(' then '))
 }else if(action==='validate'){
  validate(await json(join(dir,'conditions.json')))
 }else if(action==='report'){
  const data=await report(dir)
  const file=join(dir,'report-'+data.at+'.json')
  await save(file,data)
  console.log(file,data.summary.status,data.summary.pairs,'eligible pairs')
  for(const r of data.excluded)console.log(r.block,r.mode,r.reason)
 }else throw Error('Use init or report')
}

