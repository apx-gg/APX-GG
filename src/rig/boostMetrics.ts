import {FrameGuard,type GuardSettings,type Observation,type GuardLimits} from './frameGuard.ts'
import {TargetTracker,type Target} from './targets.ts'
import type { RigResourceSample } from './telemetry.ts'

export function pressure(samples: readonly RigResourceSample[], now = Date.now()) {
  const recent = samples.filter(s => s.at <= now && now - s.at <= 30000)
  const sustained = (test: (s: RigResourceSample) => boolean) =>
    new Set(recent.filter(test).map(s => Math.floor(s.at / 1000))).size >= 20
  const confirmed: string[] = [], suspected: string[] = []
  if (recent.some(s => s.thermalThrottle)) confirmed.push('thermal throttling')
  if (recent.some(s => s.powerThrottle)) confirmed.push('power throttling')
  if (recent.some(s => (s.gpuThermalMarginC!=null&&s.gpuThermalMarginC<=3)||s.gpuTemperatureC != null && s.gpuTemperatureLimitC != null && s.gpuTemperatureC >= s.gpuTemperatureLimitC - 3)) suspected.push('thermal pressure')
  if (sustained(s => (s.gpuPercent ?? 0) >= 95)) suspected.push('GPU')
  if (sustained(s => !!s.vramTotalBytes && (s.vramUsedBytes ?? 0) >= s.vramTotalBytes * .95)) suspected.push('VRAM')
  if (sustained(s => !!s.memoryTotalBytes && (s.memoryUsedBytes ?? 0) >= s.memoryTotalBytes * .9)) suspected.push('memory')
  if (sustained(s => (s.diskActivePercent ?? 0) >= 95)) suspected.push('storage')
  const cpu = sustained(s => (s.cpuPercent ?? 0) >= 85)
  const eligible = cpu && !confirmed.length && !suspected.length
  if (cpu) suspected.push('CPU')
  return { eligible, confirmed, suspected }
}

export type FrameMeasurementQuality={validDurationSeconds:number;expectedDurationSeconds:number;coveragePercent:number;invalidSamples:number;interruptions:number;
  sampleSufficiency:'sufficient'|'limited'|'insufficient';quality:'high'|'usable'|'degraded'|'low'|'insufficient';statisticalConfidence:'not-assessed'}

export class FrameSeries {
  private readonly limit: number
  private epoch=Date.now()
  private guard?: FrameGuard
  private objective?:Target
  retarget(objective:Target,fps:number|null){
    this.objective=objective
    this.target=fps?new TargetTracker(fps):undefined
    this.timedHistory=[]
    this.guard?.setObjective(objective,this.target?.summary().budget??null)
  }
  configureGuard(limits:GuardLimits,prefs:GuardSettings){
    if(!prefs.enabled){this.guard=undefined;return}
    if(!this.guard){
      this.guard=new FrameGuard(limits,this.target?.summary().budget,prefs)
      if(this.objective)this.guard.setObjective(this.objective,this.target?.summary().budget??null)
    }
    else this.guard.configure(limits,prefs)
  }
  private offset=0
  private foreground=true
  setForeground(on:boolean){
    if(this.foreground!==on)this.markCaptureInterruption()
    this.foreground=on
  }
  applied(at:number){this.guard?.applied(at)}
  start(epoch=Date.now()){this.epoch=epoch;this.startedAt=Date.now();this.offset=(this.startedAt-epoch)/1000}
  correlate(samples:Observation[]){this.guard?.correlate(samples)}
  private target?:TargetTracker
  private window?: { warmup:number; duration:number }
  private expectedDuration?: number
  private startedAt = Date.now()
  private previousTime?: number
  invalid = ''
  constructor(limit = 6000, window?: {warmup:number;duration:number}, fps?:number|null, limits?:GuardLimits, expectedDuration?:number,prefs?:GuardSettings) { if(limits)this.guard=new FrameGuard(limits,fps?1000/fps:null,prefs); this.limit = limit; this.window=window; this.expectedDuration=expectedDuration; if(fps)this.target=new TargetTracker(fps) }
  private columns: string[] = []
  private chain = ''
  private lastAt = 0
  private count = 0
  private elapsed = 0
  private history: number[] = []
  private timedHistory: { at:number; ms:number }[] = []
  private events: number[] = []
  private stutters = 0
  private invalidSamples = 0
  private interruptions = 0
  private powerSamples:number[]=[]
  private powerSampleAt=0
  addPowerSamples(samples:RigResourceSample[]){
    for(const sample of samples) if(sample.at>this.powerSampleAt&&sample.gpuPowerWatts!=null&&Number.isFinite(sample.gpuPowerWatts)&&sample.gpuPowerWatts>0){
      this.powerSampleAt=sample.at;this.powerSamples.push(sample.gpuPowerWatts);if(this.powerSamples.length>1800)this.powerSamples.shift()
    }
  }
  markCaptureInterruption(){
    this.interruptions++;this.guard?.reset();this.target?.interrupt()
    this.timedHistory=[];this.lastAt=0
  }

  // PresentMon v1 metrics. Keep one swap chain, never interleave streams.
  ingest(line: string, pid: number) {
    const fields = line.trim().split(',').map(value => value.trim().replace(/^"|"$/g, ''))
    if ((!this.columns.length || fields[0]==='Application' || fields[0]==='ProcessID') && fields.some(value => value.toLowerCase()==='processid')) {
      this.columns = fields.map(name => name.toLowerCase())
      return
    }
    if (fields.length !== this.columns.length) return
    const field = (name: string) => fields[this.columns.indexOf(name.toLowerCase())]
    const processId = Number(field('ProcessID'))
    if (processId !== pid) return
    const ms = Number(field('MsBetweenPresents'))
    const chain = field('SwapChainAddress')
    if(this.columns.includes('timeinseconds')&&(!field('TimeInSeconds')||!Number.isFinite(Number(field('TimeInSeconds'))))){
      this.invalidSamples++;this.markCaptureInterruption()
      if(this.window)this.invalid='Missing PresentMon timestamps'
      return
    }
    if (!chain || !(ms > 0 && Number.isFinite(ms))) {
      this.invalidSamples++
      if(this.guard)this.markCaptureInterruption()
      return
    }
    if(!this.foreground)return
    if(!this.window&&this.chain&&chain!==this.chain)return
    if(!this.window&&ms>=2000){this.previousTime=undefined;this.markCaptureInterruption();return}
    if (this.window) {
      const time = Number(field('TimeInSeconds'))-this.offset
      if (!Number.isFinite(time)) { this.invalid='Missing PresentMon timestamps'; this.invalidSamples++; return }
      if (time<this.window.warmup || time>this.window.warmup+this.window.duration) return
      if (this.chain && chain!==this.chain) this.invalid='Multiple swap chains'
      if (this.previousTime!=null && (time<=this.previousTime || Math.abs((time-this.previousTime)*1000-ms)>.2)) { this.invalid='Presentation gap'; this.invalidSamples++; this.interruptions++; this.previousTime=time; return }
      this.previousTime=time
      if (time-ms/1000<this.window.warmup) return
      if (this.count>=500000) { this.invalid='Capture limit exceeded'; return }
    } else {
      const time=Number(field('TimeInSeconds'))
      if(Number.isFinite(time)){
        if(this.previousTime!=null){
          const delta=(time-this.previousTime)*1000
          if(delta<=0||Math.abs(delta-ms)>2){this.invalidSamples++;this.markCaptureInterruption();this.previousTime=time;return}
        }
        this.previousTime=time
      }
    }
    if (!this.chain) this.chain = chain
    if (chain !== this.chain) return
    this.lastAt = Date.now()
    this.count++
    const time=Number(field('TimeInSeconds'))
    const at=Number.isFinite(time)?this.epoch+time*1000:Date.now()
    if(Number.isFinite(time)){this.guard?.add(ms,at);this.lastAt=at}
    this.target?.add(ms)
    this.elapsed += ms
    this.history.push(ms)
    this.timedHistory.push({at,ms})
    while(this.timedHistory.length>32000 || (this.timedHistory.length && this.timedHistory[0]!.at < at-31000))this.timedHistory.shift()
    if (this.history.length > this.limit) this.history.shift()
    if (ms > 50) {
      this.stutters++
      this.events.push(this.count)
      if (this.events.length > 20) this.events.shift()
    }
  }

  progress() { return {frames:this.count,seconds:this.elapsed/1000} }

  measurementQuality(now=Date.now()):FrameMeasurementQuality{
    const expected=this.expectedDuration??Math.max(this.elapsed/1000,(now-this.startedAt)/1000)
    const coveragePercent=expected>0?Math.min(100,this.elapsed/(10*expected)):0
    const quality:FrameMeasurementQuality['quality']=this.count<100?'insufficient':coveragePercent<60?'low':this.invalidSamples/Math.max(1,this.count+this.invalidSamples)>.01?'degraded':this.count>=1000&&coveragePercent>=98?'high':'usable'
    return {validDurationSeconds:this.elapsed/1000,expectedDurationSeconds:expected,coveragePercent,invalidSamples:this.invalidSamples,interruptions:this.interruptions,
      sampleSufficiency:this.count>=1000?'sufficient':this.count>=100?'limited':'insufficient',quality,statisticalConfidence:'not-assessed'}
  }

  summary() {
    if (!this.count) return null
    const sorted = [...this.history].sort((a,b) => a-b)
    const fps = (times: number[]) => 1000 * times.length / times.reduce((a,b) => a+b, 0)
    const low = (n: number) => sorted.length >= n ? fps(sorted.slice(-Math.ceil(sorted.length / n))) : null
    const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]!
    const mean=sorted.reduce((a,b)=>a+b,0)/sorted.length
    const deviation=Math.sqrt(sorted.reduce((sum,t)=>sum+(t-mean)**2,0)/sorted.length)
    const now=Date.now(), recent=this.timedHistory.filter(item=>item.at>=now-30000), recentMs=recent.map(item=>item.ms)
    const recentSorted=[...recentMs].sort((a,b)=>a-b), recentMean=recentMs.length?recentMs.reduce((a,b)=>a+b,0)/recentMs.length:0
    const recentDeviation=recentMs.length?Math.sqrt(recentMs.reduce((sum,t)=>sum+(t-recentMean)**2,0)/recentMs.length):null
    const recentBudget=this.target ? this.target.summary().budget : null
    const rollingTarget=recentBudget==null?null:{budget:recentBudget,percent:recentMs.length?100*recentMs.filter(ms=>ms<=recentBudget).reduce((a,b)=>a+b,0)/recentMs.reduce((a,b)=>a+b,0):0,validSeconds:recentMs.reduce((a,b)=>a+b,0)/1000}
    const rollingSlow=recentSorted.slice(-Math.max(1,Math.ceil(recentSorted.length*.01)))
    const rollingLow=recentSorted.length?1000*rollingSlow.length/rollingSlow.reduce((a,b)=>a+b,0):null
    const rollingP50=recentSorted.length?recentSorted[Math.ceil(recentSorted.length*.5)-1]!:null
    const rollingP99=recentSorted.length?recentSorted[Math.ceil(recentSorted.length*.99)-1]!:null
    const quality=this.measurementQuality(now)
    return { guard:this.guard?.summary(), target:this.target?.summary(), rolling:{target:rollingTarget,deviation:recentDeviation,p50:rollingP50,p99:rollingP99,low1:rollingLow,
      stuttersPerMinute:recentMs.length?recentMs.filter(ms=>ms>50).length/Math.max(recentMs.reduce((a,b)=>a+b,0)/60000,1/60):0,count:recentMs.length,seconds:recentMs.reduce((a,b)=>a+b,0)/1000},
      seconds:this.elapsed/1000, ...quality,
      deviation, count: this.count, current: Date.now() - this.lastAt <= 3000 ? fps(this.history.slice(-30)) : null, average: 1000 * this.count / this.elapsed,
      low1: low(100), low01: low(1000), p50: percentile(.5), p95: percentile(.95), p99: percentile(.99),
      stutters: this.stutters, events: [...this.events], history: this.history.slice(-180),gpuPowerWattsAverage:this.powerSamples.length?this.powerSamples.reduce((a,b)=>a+b,0)/this.powerSamples.length:null,powerSampleCount:this.powerSamples.length }
  }
}

export type BoostReport = {
  decisions?:import('./decision.ts').Decision[]
  context?:import('./receiptMetrics.ts').CaptureContext
  lifecycle?:'cancelled'|'interrupted'|'recovered'
  lastSeen?:number
  actions?:import('./receiptMetrics.ts').ActionLog[]
  observations?: ReturnType<typeof pressure>
  frames?: ReturnType<FrameSeries['summary']>
  provider?: string
  comparison?:ReturnType<typeof import("./receipt.ts").receipt>
  plan?: string
  message?: string
  overhead?: { samples: number; cpu: number; memory: number }
  hardware?: {cpu: number | null; gpu: number | null}[]
  objective?: {target:import('./targets.ts').Target;displayId:string|null;displayName:string|null;refreshRate:number|null;displayResolution:string}
  objectiveEvaluation?: import('./targets.ts').ObjectiveEvaluation
  measurement?:FrameMeasurementQuality
}
