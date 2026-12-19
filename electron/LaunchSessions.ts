import {decode} from '../src/library/notifications.ts'
import {LaunchCapture,type CapturePort} from './LaunchCapture.ts'
import type {Activity} from '../src/library/launch.ts'
import type {Actions} from '../src/library/profiles.ts'
import type {Change,Effect,Session} from '../src/library/session.ts'

export type Controls={
 count?:()=>number
 read:(key:Effect)=>string
 set:(key:Effect,value:string)=>void
 capture?:CapturePort
 eligible?:(a:Activity)=>boolean
 notify?:()=>void
 journal:()=>void
}
// Only process-local APX overrides. Durable preferences and other owners are never written.
export class LaunchSessions {
 drain(){return this.media.drain()}
 private counters=new WeakMap<Session,number>()
 private summarize(s:Session){
  const initial=this.counters.get(s)
  if(initial!==undefined&&this.controls.count)s.deferred=Math.max(0,this.controls.count()-initial)
  this.counters.delete(s)
 }
 private media=new LaunchCapture()
 private grants=new WeakMap<Activity,Actions>()
 private leases=new Map<Effect,{owners:Set<Session>;value:string;original:string}>()
 private controls:Controls
 constructor(controls:Controls){this.controls=controls}
 prepare(a:Activity){
  a.session={id:crypto.randomUUID(),stage:'Preparing',changes:[],issues:[]}
 }
 authorize(a:Activity,options:Actions){
  if(a.session?.stage!=='Awaiting confirmation'||a.state!=='Validating')return
  this.grants.set(a,{...options})
  a.session.plan={...options}
  a.session.approved=Date.now()
 }
 private persist(s:Session){
  try{this.controls.journal();return true}
  catch{if(!s.issues.includes('Journal unavailable'))s.issues.push('Journal unavailable');return false}
 }
 private acquire(s:Session,key:Effect,value:string){
  const lease=this.leases.get(key)
  if(lease&&lease.value!==value){s.issues.push(key+' conflict. Release the other session first.');return}
  const original=lease?.original??this.controls.read(key)
  const change:Change={key,original,requested:value,at:Date.now(),outcome:'pending'}
  s.changes.push(change)
  if(!this.persist(s)){change.outcome='failed';return}
  const current=lease??{value,owners:new Set<Session>(),original}
  current.owners.add(s)
  this.leases.set(key,current)
  try{
   if(!lease)this.controls.set(key,value)
   if(this.controls.read(key)!==value)throw Error()
   change.verified=value
   if(key==='quiet'&&decode(value).summary&&this.controls.count)this.counters.set(s,this.controls.count())
  }catch{
   s.issues.push(key+' unavailable')
   this.release(s,change)
  }
 }
 private release(s:Session,c:Change){
  const lease=this.leases.get(c.key)
  if(!lease?.owners.has(s))return
  try{
   if(lease.owners.size===1&&this.controls.read(c.key)!==lease.value){
    if(this.controls.read(c.key)!==lease.original&&c.verified===undefined)throw Error()
    lease.owners.delete(s)
    this.leases.delete(c.key)
    if(c.key==='quiet')this.summarize(s)
    c.outcome=c.verified?'manual override':'failed'
    return
   }
   if(lease.owners.size===1){
    this.controls.set(c.key,lease.original)
    if(this.controls.read(c.key)!==lease.original)throw Error()
    this.leases.delete(c.key)
   }else if(this.controls.read(c.key)!==lease.value)throw Error()
   lease.owners.delete(s)
   if(c.key==='quiet')this.summarize(s)
   c.finishedAt=Date.now();c.outcome='released'
  }catch{c.outcome='failed';s.stage='Recovery required'}
 }
 manual(key:Effect){
  const lease=this.leases.get(key)
  if(!lease)return
  this.controls.set(key,lease.original)
  for(const s of lease.owners){
   const c=s.changes.find(x=>x.key===key)
   if(key==='quiet')this.summarize(s)
   if(c){c.finishedAt=Date.now();c.outcome='manual override'}
  }
  this.leases.delete(key)
 }
 stop(a:Activity){
  this.grants.delete(a)
  const s=a.session
  if(!s)return
  const review=s.capture?.status==='Review Studio'
  s.stage='Restoring'
  if(s.changes.length)this.persist(s)
  for(const c of s.changes)this.release(s,c)
  if(review||s.changes.some(c=>this.leases.get(c.key)?.owners.has(s)))s.stage='Recovery required'
  else s.stage=a.state==='Exited'?'Completed':a.state==='Running'?'Degraded session':'Failed'
  this.media.finish(a)
 }
 update(a:Activity){
  if(!a.session)this.prepare(a)
  const s=a.session!
  switch(a.state){
   case 'Validating':return
   case 'Launch requested':s.stage='Launching';return
   case 'Launcher starting':case 'Awaiting game':s.stage='Awaiting game process';return
   case 'Running':case 'Already running':{
    if(s.confirmed)return
    s.confirmed=Date.now()
    const options=this.grants.get(a)
    this.grants.delete(a)
    const eligible=s.stage==='Awaiting game process'||s.stage==='Launching'
    s.stage='Active session'
    if(!eligible||a.state!=='Running'||!options)return
    this.apply(a,s,options)
    return
   }
   default:
    if(a.state==='Exited'){s.stage='Finalizing';this.persist(s)}
    this.stop(a)
  }
 }
 activate(a:Activity,options:Actions){
  const s=a.session
  if(!s||s.approved||a.requested!==null||a.state!=='Running'||s.stage!=='Active session')return
  s.approved=Date.now()
  s.plan={...options}
  this.apply(a,s,options)
 }
 private apply(a:Activity,s:Session,options:Actions){
    for(const key of ['monitor','quiet','mode'] as const){
     const v=options[key]
     if(v&&v!=='Unchanged'){
      try{this.acquire(s,key,String(v))}catch{s.issues.push(key+' unavailable')}
     }
    }
    if(options.capture!=='Off'){
     const c=this.controls
     if(c.capture&&c.eligible&&c.notify&&c.eligible(a)){
      void this.media.begin(a,options.capture==='Native session',c.capture,()=>!!c.eligible?.(a),c.journal,c.notify)
     }else s.issues.push('Studio unavailable or multiple games detected')
    }
    if(s.issues.length&&String(s.stage)!=='Recovery required')s.stage='Degraded session'
 }
}
