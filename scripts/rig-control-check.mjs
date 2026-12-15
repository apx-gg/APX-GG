// Run from the recovered worktree after building the hidden D3D11 control.
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { readRun } from './compare-boost.mjs'

const dir = 'docs/rig-validation-2026-12-12/'
function independent(text) {
  const rows = text.trim().split(/\r?\n/).slice(1).map(s => s.split(',').map(Number))
  if (rows.some(([pid,i,,freq,result],j)=>pid!==rows[0][0] || i!==j || !freq || result!==0)) throw Error('Invalid timing control')
  const ms = rows.slice(1).map((row,i)=>(row[2]-rows[i][2])*1000/row[3])
  const sorted = [...ms].sort((a,b)=>b-a)
  const rate = n => 1000*n/sorted.slice(0,n).reduce((a,b)=>a+b,0)
  const pct = p => sorted[ms.length-Math.ceil(ms.length*p)]
  return {pid:rows[0][0],frames:ms.length, seconds:(rows.at(-1)[2]-rows[0][2])/rows[0][3],
    fps:rate(ms.length),low1:rate(Math.ceil(ms.length*.01)),low01:rate(Math.ceil(ms.length*.001)),
    p50:pct(.5),p95:pct(.95),p99:pct(.99),stutters:ms.filter(v=>v>50).length, maxMs:sorted[0]}
}
if (process.argv.includes('--live')) {
  const {outputFiles} = await build({entryPoints:['electron/studio/RigFrames.ts'],bundle:true,platform:'node',format:'esm',write:false})
  const {captureFrames} = await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
  const child = spawn('build/rig-validation/RigTimingControl.exe',[],{windowsHide:true})
  let raw = ''
  child.stdout.on('data',chunk=>raw+=chunk)
  const start = performance.now(), cpu = process.cpuUsage()
  const capture = captureFrames(child.pid)
  const samples = []
  const poll = setInterval(()=>{
    const {provider,frames} = capture.read()
    samples.push({atMs:performance.now()-start,provider,count:frames?.count??0,current:frames?.current??null})
  },1000)
  try {
    const [exit] = await once(child,'close')
    if(exit!==0) throw Error('Control failed '+exit)
    const atExit = capture.read().frames?.count ?? 0
    await capture.stop()
    const {provider,frames} = capture.read()
    const cost = process.cpuUsage(cpu)
    const result = {atExit,reference:independent(raw),provider,frames,seconds:(performance.now()-start)/1000,harnessCpuSeconds:(cost.user+cost.system)/1e6,samples}
    await writeFile(dir+'drain-qpc.csv',raw,{flag:'wx'})
    await writeFile(dir+'drain.json',JSON.stringify(result,null,2),{flag:'wx'})
    console.log({...result,frames:{...frames,history:undefined},samples:samples.slice(-3)})
  } finally {clearInterval(poll); await capture.stop()}
} else {
  const reference = independent(await readFile(dir+'control-qpc.csv','utf8'))
  const observed = await readRun(dir+'control-present.csv',reference.pid)
  console.log({reference,observed})
  if (reference.frames!==observed.frames || Math.abs(reference.seconds-observed.seconds)>.001) throw Error('Presentation mismatch')
}
