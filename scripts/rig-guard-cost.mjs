// node --experimental-strip-types scripts/rig-guard-cost.mjs
import {readFileSync} from 'node:fs'
import {FrameGuard} from '../src/rig/frameGuard.ts'
const rows=readFileSync('docs/rig-validation-2026-12-12/control-present.csv','utf8').trim().split(/\r?\n/).slice(1)
const frames=rows.map(row=>row.split(',')).map(c=>[Number(c[9]),1000*Number(c[7])]).filter(([ms,t])=>ms>0&&Number.isFinite(t))
if(!frames.length)throw Error('No recorded intervals')
function trial(){
  const start=performance.now()
  const cpu=process.cpuUsage()
  for(let n=0;n<100;n++){
    const guard=new FrameGuard()
    for(const [ms,t] of frames)guard.add(ms,t)
    guard.summary()
  }
  const used=process.cpuUsage(cpu)
  return {wallUs:1000*(performance.now()-start)/100/frames.length,cpuUs:(used.user+used.system)/100/frames.length}
}
trial()
const results=Array.from({length:7},trial).sort((a,b)=>a.wallUs-b.wallUs)
console.log({intervals:frames.length,medianWallUs:results[3].wallUs,results})
