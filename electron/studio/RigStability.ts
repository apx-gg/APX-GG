import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {classify,coverage,duration,mib,safety,validate,type Command,type Config,type Device,type Run,type State,type Result} from '../../src/rig/stability.ts'
import {compatibility,type Compatibility,type SensorSample} from '../../src/rig/stabilitySensors.ts'
import {SliceWorker,windowsEvents} from './StabilityWorker.ts'
import {readRecoverableJson,writeRecoverableJson} from './studioConfigFile.ts'

type Api={
 active:(on:boolean)=>void
 device:(profile:string)=>Promise<Device>
 conflicts:()=>string[]
 sample:()=>SensorSample|undefined
 profiles:()=>State['profiles']
 confirm:(config:Config)=>Promise<boolean>
 receipts:(runs:Run[])=>void
 events?:typeof windowsEvents
}
export class RigStability{
 private api:Api
 private file:string
 private records:Run[]=[]
 private keep=20
 private live?:Run
 private key?:string
 private verification?:Compatibility
 private blocked:string[]=['Check conditions before starting.']
 private worker?:SliceWorker
 private timer?:ReturnType<typeof setInterval>
 private pending?:Promise<void>
 private writing:Promise<void>=Promise.resolve()
 private preparing=false
 private cancelled=false
 private finalizing?:Promise<void>
 private failed=false
 private origin=0
 private nextSample=0
 private lastLog=0
 private checkedAt=0
 constructor(root:string,api:Api){this.api=api;this.file=join(root,'rig-stability-v1.json')}
 get busy(){return !!this.live||this.preparing||!!this.finalizing}
 async initialize(){
  try{
   const saved=await readRecoverableJson(this.file) as {version:number;keep:number;records:Run[]}|null
   if(!saved)return
   if(saved.version!==1||![10,20,50].includes(saved.keep)||!Array.isArray(saved.records))throw Error()
   this.keep=saved.keep;this.records=saved.records.slice(0,this.keep)
   for(const r of this.records){
    r.config=validate(r.config)
    if(!Array.isArray(r.events)||!Array.isArray(r.points)||!Array.isArray(r.limitations))throw Error()
    if(!r.result){
     r.result='Interrupted';r.phase='Interrupted';r.end=r.start+Math.round(r.elapsed*1000)
     r.limitations.push('Last checkpoint only. Exit time and cause unknown.')
     r.coverage=coverage(r)
    }
   }
   await this.save()
   this.api.receipts(this.records)
  }catch{this.failed=true;this.records=[]}
 }
 private save(){
  const value=structuredClone({version:1,keep:this.keep,records:this.records})
  const task=this.writing.then(()=>writeRecoverableJson(this.file,value))
  this.writing=task.catch(()=>{this.failed=true})
  return task
 }
 view():State{
  return {verification:this.verification,keep:this.keep,history:this.live?[]:this.records.filter(r=>r.result&&r!==this.live),live:this.live,busy:this.busy,key:this.key,
    blocked:this.failed?['History unavailable. Tests locked to protect recovery data.']:this.blocked,profiles:this.api.profiles()}
 }
 async command(cmd:Command){
  if(cmd.kind==='view')return this.view()
  if(cmd.kind==='stop'){await this.stop();return this.view()}
  if(this.busy||this.failed)throw Error('Stability Lab busy or storage unavailable')
  this.preparing=true;this.cancelled=false
  try{
   if(cmd.kind==='delete'||cmd.kind==='keep'){
    if(cmd.kind==='keep'){
     if(![10,20,50].includes(cmd.value))throw Error('Invalid retention')
     this.keep=cmd.value;this.records=this.records.slice(0,this.keep)
    }else this.records=this.records.filter(r=>r.id!==cmd.id)
    await this.save()
    await this.writing
    await this.save()
    return {...this.view(),busy:false}
   }
   if(cmd.kind!=='start'&&cmd.kind!=='preflight')throw Error('Invalid request')
   const config=validate(cmd.config)
   this.api.active(true)
   const first=await this.check(config)
   if(cmd.kind==='start'&&!this.cancelled&&!this.blocked.length&&await this.api.confirm(config)&&!this.cancelled){
    const device=await this.check(config)
    if(first.key!==device.key)this.blocked.push('Configuration changed during review')
    if(!this.blocked.length&&!this.cancelled){
     const run:Run={origin:'Physical',verification:this.verification,id:randomUUID(),config,device,start:Date.now(),phase:'Warmup',elapsed:0,coverage:0,points:[],events:[],passes:0,limitations:[]}
     this.records=[run,...this.records].slice(0,this.keep)
     await this.save()
     this.live=run;this.origin=performance.now();this.nextSample=0;this.lastLog=run.start;this.checkedAt=0
     if(this.cancelled)await this.finish('User cancelled')
     else this.timer=setInterval(()=>{try{this.tick()}catch{void this.finish('Safety termination','Supervisor or worker failure')}},100)
    }
   }
  }finally{
   this.preparing=false
   if(!this.live)this.api.active(false)
  }
  return this.view()
 }
 private async check(c:Config){
  const device=await this.api.device(c.profile)
  this.key=device.key
  const issues:string[]=[]
  if(c.profile&&!device.reference)issues.push('Tuning reference is missing or incompatible')
  const conflicts=this.api.conflicts()
  if(!conflicts.length){
   try{await (this.api.events??windowsEvents)(Date.now()-1000,Date.now())}
   catch{issues.push('Windows event visibility unavailable')}
  }
  const report=this.verification=compatibility(c,device,this.api.sample(),Date.now(),this.records,
   [...new Set([...issues,...conflicts,...this.api.conflicts()])])
  this.blocked=[...report.workloads.find(w=>w.mode===c.mode)!.blocked]
  return device
 }
 private async log(r:Run,end:number){
  try{
   const rows=await (this.api.events??windowsEvents)(Math.max(r.start,this.lastLog-2000),end)
   for(const row of rows)if(row.at>=r.start&&row.at<=end&&r.events.length<100&&!r.events.some(e=>e.at===row.at&&e.kind===row.kind&&e.id===row.id))r.events.push(row)
   r.logThrough=this.lastLog=end
  }catch{if(!r.limitations.includes('Event log gap'))r.limitations.push('Event log gap')}
 }
 private tick(){
  const r=this.live
  if(!r||this.finalizing)return
  const c=r.config,now=Date.now(),seconds=(performance.now()-this.origin)/1000
  r.elapsed=seconds
  const abort=(result:Result,message:string)=>void this.finish(result,message)
  if(this.failed)return abort('Safety termination','Journal unavailable')
  if(Math.abs(now-r.start-seconds*1000)>3000||seconds>duration(c)+1)return abort('Safety termination','Clock or supervisor interruption')
  if(r.events.length||r.limitations.length)return abort('Safety termination','System event or event visibility loss')
  if(this.worker?.error)return abort(this.worker.error.includes('mismatch')?'Errors detected':'Safety termination',this.worker.error)
  if(seconds>=this.nextSample||seconds>=duration(c)){
   this.nextSample=seconds+0.49
   const conflicts=this.api.conflicts()
   if(conflicts.length)return abort('Safety termination',conflicts[0]!)
   const sample=this.api.sample()
   const problem=safety(sample,c,Date.now())
   if(problem||!sample)return abort(problem?.startsWith('Missing')?'Insufficient telemetry':'Safety termination',problem??'Missing sample')
   if(sample.at>=r.start&&r.points.at(-1)?.at!==sample.at)r.points.push(sample)
   r.coverage=coverage(r)
   if(seconds>=duration(c))return void this.finish()
   if(seconds-this.checkedAt>=6&&!this.pending){
    this.checkedAt=seconds
    this.pending=this.log(r,now).finally(()=>{this.pending=undefined})
    void this.save().catch(()=>{this.failed=true})
   }
  }
  if(seconds<c.warmup)return
  if(seconds>=c.warmup+c.seconds){
   if(r.phase==='Cooldown')return
   r.phase='Cooldown'
   if(this.worker){r.passes=this.worker.passes;void this.worker.stop().catch(()=>{this.failed=true})}
   return
  }
  r.phase=c.mode
  if(mib(c)){
   this.worker??=new SliceWorker(false,c.intensity,Math.ceil((c.warmup+c.seconds-seconds)*1000))
   this.worker.tick();r.passes=this.worker.passes
  }
 }
 async interrupt(){
  this.cancelled=true
  if(this.live)await this.finish('Interrupted','System suspend')
 }
 async stop(){
  this.cancelled=true
  if(this.live)await this.finish('User cancelled')
  await this.finalizing
  await this.writing
 }
 private finish(result?:Result,reason?:string){
  if(this.finalizing)return this.finalizing
  const r=this.live!
  clearInterval(this.timer)
  r.end=Date.now()
  if(reason)r.events.push({at:r.end,kind:reason})
  r.phase='Finalizing'
  this.finalizing=(async()=>{
   if(this.worker)r.passes=this.worker.passes
   await this.worker?.stop()
   if(!result&&this.worker?.error){
    const reason=this.worker.error
    r.events.push({at:r.end!,kind:reason})
    result=reason.includes('mismatch')?'Errors detected':'Safety termination'
   }
   this.worker=undefined
   this.api.active(false)
   await this.pending
   await this.log(r,r.end!)
   if(!result&&this.failed)result='Safety termination'
   if(!result&&mib(r.config)&&!r.points.some(p=>p.at>=r.start+(r.config.warmup+r.config.seconds)*1000))
    r.limitations.push('No cooldown samples')
   if(!result){
    const device=await this.api.device(r.config.profile).catch(()=>null)
    if(device?.key!==r.device.key)r.limitations.push('Hardware or configuration changed')
   }
   r.coverage=coverage(r)
   r.result=result??classify(r);r.phase=r.result
   await this.save()
   this.api.receipts(this.records)
  })().catch(()=>{this.api.active(false);this.failed=true}).finally(()=>{this.live=undefined;this.finalizing=undefined})
  return this.finalizing
 }
}

