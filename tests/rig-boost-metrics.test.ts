import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameSeries, pressure } from '../src/rig/boostMetrics.ts'

test('PresentMon intervals stay scoped to one PID and swap chain with bounded frame history', () => {
  const series = new FrameSeries()
  series.ingest('Application,ProcessID,SwapChainAddress,MsBetweenPresents',42)
  for (const row of ['game,11,A,10','game,42,A,0','game,42,A,NA','game,42,A,-1']) series.ingest(row,42)
  assert.equal(series.summary(),null)
  series.ingest('game,42,A,10',42)
  series.ingest('game,42,B,70',42)
  assert.equal(series.summary()?.low1,null)
  for (let i=1;i<999;i++) series.ingest('game,42,A,10',42)
  series.ingest('game,42,A,100',42)
  const f = series.summary()!
  assert.equal(f.average,1000000/10090)
  assert.equal(f.low1,10000/190)
  assert.equal(f.low01,10)
  assert.equal(f.p99,10)
  assert.equal(f.current,30000/390)
  assert.deepEqual(f.events,[1000])
  assert.equal(f.history.length,180)
})

test('only sustained fresh CPU pressure without competing constraints supports performance escalation', () => {
  const now = 30000
  const samples = Array.from({length:20},(_,i)=>({at:now-i*1000,cpuPercent:91,memoryUsedBytes:30,memoryTotalBytes:100}))
  assert.equal(pressure(samples,now).eligible,true)
  assert.equal(pressure(samples,now+31000).eligible,false)
  assert.equal(pressure(samples.map(s=>({...s,at:now})),now).eligible,false)
  for (const evidence of [{gpuPercent:97},{memoryUsedBytes:95},{vramUsedBytes:99,vramTotalBytes:100},{diskActivePercent:99},{gpuTemperatureC:85,gpuTemperatureLimitC:87}]) {
    const result = pressure(samples.map(s=>({...s,...evidence})),now)
    assert.equal(result.eligible,false)
    assert.deepEqual(result.confirmed,[])
  }
  const result = pressure(samples.map(s=>({...s,thermalThrottle:true,powerThrottle:true})),now)
  assert.deepEqual(result.confirmed,['thermal throttling','power throttling'])
  assert.equal(result.eligible,false)
})

test('Intel PresentMon 2.3.1 v1 header and real control interval are accepted only for the correct PID', () => {
  const series = new FrameSeries()
  series.ingest('Application,ProcessID,SwapChainAddress,Runtime,SyncInterval,PresentFlags,Dropped,TimeInSeconds,msInPresentAPI,msBetweenPresents,AllowsTearing',29888)
  series.ingest('RigTimingControl.exe,777,0x1,DXGI,0,0,0,3.6814072,0.2154,99,0',29888)
  assert.equal(series.summary(),null)
  series.ingest('RigTimingControl.exe,29888,0x000001FD8E446AD0,DXGI,0,0,0,3.6814072,0.2154,15.2671,0',29888)
  assert.deepEqual(series.summary()?.history,[15.2671])
})
