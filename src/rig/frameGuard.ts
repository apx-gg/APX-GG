import type {Target} from './targets.ts'
import type { RigResourceSample } from './telemetry.ts'
export type GuardLimits={spike:number;drop:number;seconds:number}
export const defaults:GuardLimits={spike:50,drop:20,seconds:3}
export function validLimits(v:unknown):v is GuardLimits{
  if(!v||typeof v!=='object')return false
  const {spike,drop,seconds}=v as GuardLimits
  return [spike,drop,seconds].every(Number.isInteger)&&spike>=15&&spike<=500&&drop>=5&&drop<=80&&seconds>=2&&seconds<=30
}
export const guardDefaults={enabled:true,silent:true,post:true,overlay:true,showTarget:true,showPeaks:true,sensitivity:100,minimum:1,cooldown:120,retention:40,duration:60,
  links:[] as {session:string;run:string}[]}
export type GuardSettings=typeof guardDefaults
export function validGuard(v:unknown):v is GuardSettings{
  if(!v||typeof v!=='object')return false
  const p=v as GuardSettings
  return Object.keys(p).every(k=>Object.hasOwn(guardDefaults,k))&&[p.enabled,p.silent,p.post,p.overlay,p.showTarget,p.showPeaks].every(x=>typeof x==='boolean')
    &&[80,100,120].includes(p.sensitivity)&&[1,2,3].includes(p.minimum)&&[30,120,300].includes(p.cooldown)
    &&[10,20,40].includes(p.retention)&&[30,60,120].includes(p.duration)&&Array.isArray(p.links)&&p.links.length<=60
    &&p.links.every(l=>l&&Object.keys(l).length===2&&[l.session,l.run].every(id=>typeof id==='string'&&id.length<=100))
}
export type Observation=RigResourceSample & {appCpu?:number|null;appMemory?:number|null;backgroundCpu?:number|null;cpuClockMHz?:number|null}
export function factors(s?:Observation){
  if(!s)return []
  const result:string[]=[]
  if((s.cpuPercent??0)>=85||s.cpuCorePercent?.some(c=>c>=95))result.push('CPU limitation')
  if((s.gpuPercent??0)>=95)result.push('GPU limitation')
  if(s.memoryTotalBytes&&(s.memoryUsedBytes??0)>=.9*s.memoryTotalBytes)result.push('memory pressure')
  if(s.vramTotalBytes&&(s.vramUsedBytes??0)>=.95*s.vramTotalBytes)result.push('VRAM pressure')
  if((s.diskActivePercent??0)>=95)result.push('storage-related interruption')
  if(s.thermalThrottle)result.push('thermal limitation')
  if(s.powerThrottle)result.push('power limitation')
  if((s.backgroundCpu??0)>=20)result.push('other process activity')
  if((s.appCpu??0)>=5)result.push('APX CPU activity')
  return result
}
type Event={objective?:Target;at:number;kind:'stutter'|'microstutter'|'degradation';ms:number;baseline:number|null;sample?:Observation;
  severity:number;duration:number;delta:number|null;budget:number|null;afterPlan:boolean;quality:string}
type Point={at:number;mean:number;peak:number;p99:number;sd:number;met:number|null;cpu?:number|null;gpu?:number|null}
export class FrameGuard {
  private limits:GuardLimits
  private prefs:GuardSettings
  private objective?:Target
  private budget:number|null
  private durations:number[]=[]
  private batch:number[]=[]
  private points:Point[]=[]
  private micros:number[]=[]
  private time=0
  private bad=0
  private total=0
  private counts={stutter:0,microstutter:0,degradation:0}
  private degraded=false
  private events:Event[]=[]
  private history:Observation[]=[]
  private planAt=0
  private last=0
  private activeDrop?:Event
  private lastAnomaly=0
  constructor(limits=defaults,budget:number|null=null,prefs=guardDefaults){
    this.limits=limits;this.prefs=prefs;this.budget=budget
  }
  setObjective(objective:Target,budget:number|null){
    this.objective=objective
    this.budget=budget
    this.points=[]
    this.batch=[];this.time=0;this.micros=[]
  }
  configure(limits:GuardLimits,prefs:GuardSettings){
    this.limits=limits;this.prefs=prefs
    this.events=this.events.slice(-prefs.retention)
  }
  applied(at:number){if(this.baseline())this.planAt=at}
  reset(){
    this.durations=[];this.batch=[];this.micros=[];this.time=this.bad=this.last=this.planAt=0
    this.degraded=false;this.activeDrop=undefined
  }
  correlate(samples:Observation[]){
    this.history=samples.slice(-31)
    for(const e of this.events){
      const s=this.near(e.at)
      if(s&&(!e.sample||Math.abs(s.at-e.at)<Math.abs(e.sample.at-e.at)))e.sample=s
    }
    for(const p of this.points.slice(-5)){
      const s=this.near(p.at)
      if(s){p.cpu=s.cpuPercent;p.gpu=s.gpuPercent}
    }
  }
  private near(at:number){
    const sample=this.history.reduce<Observation|undefined>((best,s)=>Math.abs(at-s.at)<Math.min(2501,best?Math.abs(best.at-at):Infinity)?s:best,undefined)
    if(!sample)return
    const aligned={...sample}
    const stale=(stamp?:number)=>stamp!=null&&(!stamp||Math.abs(at-stamp)>2500)
    if(stale(sample.windowsAt)){
      aligned.cpuClockMHz=null
      aligned.diskActivePercent=aligned.diskReadBytesPerSecond=aligned.diskWriteBytesPerSecond=null
      aligned.networkReceiveBytesPerSecond=aligned.networkSendBytesPerSecond=null
    }
    if(stale(sample.gpuAt))aligned.gpuPercent=null
    if(stale(sample.nvidiaAt)){
      aligned.gpuMemoryClockMHz=aligned.gpuFanPercent=aligned.gpuLimitWatts=aligned.gpuThermalMarginC=aligned.gpuTemperatureC=aligned.gpuTemperatureLimitC=aligned.gpuClockMHz=aligned.gpuPowerWatts=null
      aligned.thermalThrottle=aligned.powerThrottle=null
      aligned.vramUsedBytes=aligned.vramTotalBytes=null
    }
    return aligned
  }
  private record(kind:Event['kind'],ms:number,at:number,duration:number,severity:number){
    const baseline=this.baseline()
    const e:Event={objective:this.objective,kind,ms,at,duration,severity,baseline,budget:this.budget,sample:this.near(at),
      delta:baseline?ms-1000/baseline:null,quality:baseline?'adaptive reference':'limited · warming up',
      afterPlan:kind==='degradation'&&this.planAt>0&&at-duration>=this.planAt&&at-this.planAt<=30000}
    this.lastAnomaly=at
    if(severity>=this.prefs.minimum){
      this.events.push(e);this.total++;this.counts[kind]++
      if(this.events.length>this.prefs.retention)this.events.shift()
    }
    return e
  }
  private baseline(){
    return this.durations.length<5?null:1000*this.durations.length/this.durations.reduce((a,b)=>a+b,0)
  }
  add(ms:number,at:number){
    if(!Number.isFinite(at)||!Number.isFinite(ms)||ms<=0||ms>=2000){this.reset();return}
    if(this.last&&(at<=this.last||Math.abs(at-this.last-ms)>3))this.reset()
    this.last=at
    const baseline=this.baseline(), scale=this.prefs.sensitivity/100
    const typical=baseline?1000/baseline:0
    if(ms>Math.max(this.limits.spike*scale,typical*1.5)){
      this.record('stutter',ms,at,ms,ms>=100?3:ms>=70?2:1)
    }else if(typical&&ms>typical*(1+.5*scale)&&this.batch.at(-1)!=null&&this.batch.at(-1)!<=typical*1.2){
      this.micros=this.micros.filter(t=>at-t<=1000)
      this.micros.push(at)
      if(this.micros.length>=3){
        this.record('microstutter',ms,at,at-this.micros[0]!+ms,2)
        this.micros=[]
      }
    }
    this.batch.push(ms);this.time+=ms
    if(this.batch.length>4096){this.reset();return}
    if(this.time<1000)return
    const frames=this.batch.length,mean=this.time/frames,sorted=this.batch.sort((a,b)=>a-b)
    const budget=this.budget
    this.points.push({at,mean,peak:sorted[frames-1]!,p99:sorted[Math.ceil(frames*.99)-1]!,
      sd:Math.sqrt(sorted.reduce((s,m)=>s+(m-mean)**2,0)/frames),
      met:budget?100*sorted.reduce((s,m)=>s+(m<=budget?m:0),0)/this.time:null})
    if(this.points.length>120)this.points.shift()
    if(frames<5){this.reset();return}
    if(baseline && 1000/mean<baseline*(1-this.limits.drop*scale/100)){
      this.bad+=this.time
      if(!this.degraded && this.bad>=this.limits.seconds*1000){
        this.degraded=true
        this.activeDrop=this.record('degradation',mean,at,this.bad,3)
      }
      if(this.activeDrop)this.activeDrop.duration=this.bad
    }else{
      this.bad=0;this.degraded=false;this.activeDrop=undefined
      this.durations.push(mean)
      if(this.durations.length>15)this.durations.shift()
    }
    this.batch=[];this.time=0
  }
  summary(){return {counts:{...this.counts},lastAnomaly:this.lastAnomaly,baseline:this.baseline(),degraded:this.degraded,total:this.total,events:this.events.slice(),points:this.points.slice(),limits:this.limits}}
}
export type GuardReport=ReturnType<FrameGuard['summary']>
export function shouldNotify(g:GuardReport,previousTotal:number,p:GuardSettings,last:number,now:number){
  const event=g.events.at(-1)
  return !!(event&&p.enabled&&!p.silent&&g.baseline&&g.total>previousTotal&&event.at>last&&event.at<=now
    &&now-event.at<=3500&&now-last>=p.cooldown*1000)
}
export function guardMessage(g?:GuardReport,now=Date.now()){
  const point=g?.points?.at(-1)
  if(!g?.baseline||!point||now-point.at>3500||point.at>now+1000)return 'Insufficient measurement data.'
  const recent=g.events.filter(e=>e.at>=now-30000)
  const hints=[...new Set(recent.flatMap(e=>factors(e.sample)))].map(f=>'Possible '+f+'.')
  return [g.degraded?'Sustained performance degradation detected.':recent.length||g.lastAnomaly>=now-30000&&g.lastAnomaly>0?'Occasional frame-time spikes or drops detected.':
    point.mean>1200/g.baseline?'Collecting performance data.': 'Performance is stable within selected thresholds.',...hints].join(' ')
}
