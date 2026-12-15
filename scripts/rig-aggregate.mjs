// Aggregate only explicitly selected, reviewed benchmark blocks.
import { readFile } from 'node:fs/promises'
import { FrameSeries } from '../src/rig/boostMetrics.ts'
const folder = 'docs/rig-validation-2026-12-12/'
const control = process.argv[2] === '--control'
const blocks = process.argv.slice(control ? 3 : 2).map(Number)
if (!blocks.length || blocks.some(b => !Number.isSafeInteger(b) || b<1) || new Set(blocks).size !== blocks.length) throw Error('Specify unique block numbers')
const modes = ['closed','inactive','monitor',...(control ? [] : ['boost','minimized'])]
const read = async path => JSON.parse(await readFile(path, 'utf8'))
const mean = a => a.reduce((s,v)=>s+v,0)/a.length
const stats = a => {
  if (!a.every(Number.isFinite)) return null
  const m = mean(a)
  return {mean:m,min:Math.min(...a),max:Math.max(...a),sd:a.length>1 ? Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1)) : null}
}
const runs = []
let config
for (const block of blocks) for (const mode of modes) {
  const base = folder+'run-'+block+'-'+mode+'/'
  const meta = await read(base+'meta.json')
  const key = JSON.stringify([meta.game,meta.scenario,meta.seconds])
  config ??= key
  if (key !== config || meta.mode !== mode || meta.block !== block || meta.control !== control || !Array.isArray(meta.reject) || meta.reject.length || meta.startPlan!==meta.endPlan)
    throw Error('Incomplete, mismatched or rejected run '+base)
  if (!control) {
    const review = await read(base+'review.json')
    if (![review.gameplayOnly,review.modeVerified,review.settingsMatched,review.foregroundConfirmed,review.restorationChecked].every(flag=>flag===true))
      throw Error('Manual scene, mode, settings and restoration review required for '+base)
  }
  if (control && mode !== 'closed') {
    const {sessions} = await read(base+'session.json')
    if (mode==='monitor' ? sessions.length!==1 || sessions[0].state!=='completed' ||
        !sessions[0].pids.includes(meta.gamePid) || sessions[0].appliedActions.length : sessions.length!==0)
      throw Error('Control session identity or mode mismatch '+base)
  }
  const raw = await readFile(base+'frames.csv')
  const csv = raw.toString(raw[1]===0 || raw.readUInt16LE(0)===0xfeff ? 'utf16le' : 'utf8').trim().split(/\r?\n/)
  const columns = csv[0].toLowerCase().split(',')
  const field = (r,k) => r[columns.indexOf(k)]
  const series = new FrameSeries(Infinity)
  const chains = new Set()
  let last, first, maxMs=0, dropped=0, index=0
  series.ingest(csv[0],meta.gamePid)
  for (const line of csv.slice(1)) {
    const row=line.split(',')
    const ms=Number(field(row,'msbetweenpresents')), time=Number(field(row,'timeinseconds'))
    if (row.length!==columns.length || Number(field(row,'processid'))!==meta.gamePid ||
        field(row,'application')?.toLowerCase()!==meta.game.toLowerCase()+'.exe' ||
        !Number.isFinite(time) || !(ms>0) || (last!=null && (time<=last || Math.abs((time-last)*1000-ms)>0.2)))
      throw Error('Check target, gap or malformed timestamps '+base)
    first ??= time-ms/1000
    last=time
    if (control && ++index>1000) continue
    if (control && ms>=350) throw Error('Planned pause entered control interval '+base)
    maxMs=Math.max(maxMs,ms)
    if (field(row,'dropped')==='1') dropped++
    chains.add(field(row,'swapchainaddress'))
    series.ingest(line,meta.gamePid)
  }
  const f=series.summary()
  if (chains.size!==1 || !f || f.count!==(control ? 1000 : csv.length-1) || Math.abs((last-first)/meta.seconds-1)>.02 || f.count<1000)
    throw Error('Check swap chains, coverage and sample size '+base)
  const telemetry=(await read(base+'telemetry.json')).slice(1).filter(s=>!control || s.seconds<=15.4)
  if (telemetry.length<meta.seconds*.8 || telemetry.some((s,i)=>i && s.seconds-telemetry[i-1].seconds>2.5)) throw Error('Telemetry gap '+base)
  const avg = fn => { const a=telemetry.map(fn); return a.every(Number.isFinite) ? mean(a) : null }
  const gpu = i => avg(s=>parseFloat(s.gpuPctTempCPowerW?.split(',')[i]))
  runs.push({block,mode,frames:f.count,average:f.average,low1:f.low1,low01:f.low01,p50:f.p50,p95:f.p95,p99:f.p99,
    maxMs,dropped,stutters:f.stutters,stuttersPerMin:f.stutters*60*f.average/f.count,
    cpu:avg(s=>s.hostCpuPct),gpu:gpu(0),gpuC:gpu(1),gpuWatts:gpu(2),
    apxCpu:avg(s=>s.apx.cpuPct),apxMiB:avg(s=>s.apx.workingMiB),apxPeakMiB:Math.max(...telemetry.map(s=>s.apx.workingMiB)),
    collectorCpu:avg(s=>s.collector.cpuPct),collectorMiB:avg(s=>s.collector.workingMiB)})
}
const summary = {}
for (const mode of modes) {
  const rows = runs.filter(r=>r.mode===mode)
  summary[mode] = {}
  for (const key of Object.keys(rows[0]).slice(2)) {
    const values = rows.map(r=>r[key])
    const differences = rows.map(r=>r[key]-runs.find(b=>b.block===r.block && b.mode==='closed')[key])
    summary[mode][key]={observed:stats(values),pairedVsClosed:stats(values) && runs.filter(r=>r.mode==='closed').every(r=>Number.isFinite(r[key])) ? stats(differences) : null}
  }
}
console.log(JSON.stringify({control,config:JSON.parse(config),runs,summary},null,2))
