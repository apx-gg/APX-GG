import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { FrameSeries } from '../src/rig/boostMetrics.ts'

export async function readRun(file, pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) throw Error('Expected game PID for ' + file)
  const series = new FrameSeries(Infinity)
  for await (const line of createInterface({input:createReadStream(file)})) series.ingest(line,pid)
  const f = series.summary()
  if (!f || f.count < 1000) throw Error('Insufficient frames for lows in ' + file)
  return {seconds: f.count/f.average, frames:f.count, fps:f.average, low1:f.low1, low01:f.low01,
    p50:f.p50,p95:f.p95,p99:f.p99, stuttersPerMinute:f.stutters*60*f.average/f.count}
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (!args.length || args.length % 4) throw Error('Supply paired closed.csv PID boost.csv PID groups')
  const pairs = []
  while (args.length) {
    const [a,pidA,b,pidB] = args.splice(0,4)
    if (a === b) throw Error('Provide separate captures')
    const closed = await readRun(a,Number(pidA)), boost = await readRun(b,Number(pidB))
    if (Math.abs(closed.seconds-boost.seconds) > 0.02*closed.seconds) throw Error('Capture durations differ by more than 2%')
    const change = Object.fromEntries(Object.keys(closed).map(k => [k,boost[k]-closed[k]]))
    pairs.push({closed,boost,change})
  }
  const median = Object.fromEntries(Object.keys(pairs[0].change).map(k => {
    const ordered = pairs.map(p=>p.change[k]).sort((a,b)=>a-b)
    const i = Math.floor(ordered.length/2)
    return [k,ordered.length%2 ? ordered[i] : (ordered[i-1]+ordered[i])/2]
  }))
  console.log(JSON.stringify({pairs,medianPairedDifference:median}, null, 2))
}
