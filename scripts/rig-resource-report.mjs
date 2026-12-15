// ABBA protocol, run the original and candidate builds against the same hidden control.
import { readFile } from 'node:fs/promises'
const folder='docs/rig-validation-2026-12-12/'
const load=async path=>JSON.parse(await readFile(path,'utf8'))
const mean=v=>v.reduce((a,b)=>a+b,0)/v.length
export function costs(rows){
  const data=rows.slice(1).filter(r=>r.seconds<=15.4)
  if(data.length<13 || data.some(r=>!r.apx.workingMiB || r.apx.pids.length<4 || !Number.isFinite(r.apx.cpuPct)))
    throw Error('Incomplete APX process tree')
  return {n:data.length,cpu:mean(data.map(r=>r.apx.cpuPct)),workingMiB:mean(data.map(r=>r.apx.workingMiB)),
    peakMiB:Math.max(...data.map(r=>r.apx.workingMiB)),processes:mean(data.map(r=>r.apx.pids.length))}
}
if(import.meta.main){
  const blocks=process.argv.slice(2).map(Number)
  if(blocks.length!==4 || new Set(blocks).size!==4 || !blocks.every(Number.isSafeInteger))throw Error('Supply four ABBA block numbers')
  const runs=[]
  for(const [i,block] of blocks.entries()){
    const base=folder+'run-'+block+'-monitor/'
    const meta=await load(base+'meta.json')
    const {sessions}=await load(base+'session.json')
    const s=sessions[0]
    if(meta.reject?.length!==0 || meta.endPlan!==meta.startPlan || !meta.control || meta.seconds!==16 ||
      sessions.length!==1 || s.state!=='completed' || !s.pids.includes(meta.gamePid) || s.appliedActions.length || s.report.overhead.samples<15)
      throw Error('Unmatched control session '+block)
    const telemetry=await load(base+'telemetry.json')
    runs.push({block,version:i===0||i===3?'before':'after',...costs(telemetry)})
  }
  const summary=Object.fromEntries(['before','after'].map(version=>{
    const group=runs.filter(r=>r.version===version)
    return [version,{cpu:mean(group.map(r=>r.cpu)),workingMiB:mean(group.map(r=>r.workingMiB))}]
  }))
  console.log(JSON.stringify({runs,summary},null,2))
}
