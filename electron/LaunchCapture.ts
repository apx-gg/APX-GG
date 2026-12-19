import type {Activity} from '../src/library/launch.ts'
import type {Capture} from '../src/library/session.ts'

// Authority is held only in main memory. A persisted id is never a stop credential.
export type OwnedCapture={
 id:string
 stop:()=>Promise<unknown>
 completed:Promise<{interrupted:boolean}>
}
export type CaptureRequest={
 valid:()=>boolean
 reserve:(id:string,replay:boolean)=>void
 started:()=>void
}
export type CapturePort=(request:CaptureRequest,record:boolean)=>Promise<OwnedCapture|null>
export class LaunchCapture{
 private finalizers=new Set<OwnedCapture['completed']>()
 async drain(){await Promise.allSettled([...this.finalizers])}
 private pending=new WeakMap<Activity,{live:boolean;handle?:OwnedCapture;notify:()=>void}>()
 async begin(a:Activity,record:boolean,port:CapturePort,valid:()=>boolean,save:()=>void,notify:()=>void){
  const s=a.session!
  if(this.pending.has(a)||s.capture)return
  const state:Capture={status:'Checking',at:Date.now(),replay:false}
  s.capture=state
  const token:{live:boolean;handle?:OwnedCapture;notify:()=>void}={live:true,notify}
  this.pending.set(a,token)
  const allowed=()=>token.live&&a.state==='Running'&&valid()
  try{
   const handle=await port({
    valid:allowed,
    reserve:(id,replay)=>{
     if(!record||!allowed()||state.id)throw Error('Capture scope expired')
     Object.assign(state,{id,replay,status:'Starting'})
     save()
    },
    started:()=>{if(token.live&&state.status==='Starting'){state.status='Recording';state.startedAt=Date.now();notify()}}
   },record)
   if(!handle){
    if(record)throw Error('Unavailable')
    state.status=token.live?'Ready':'Unavailable'
    this.pending.delete(a)
    notify()
    return
   }
   if(!state.id||state.id!==handle.id)throw Error('Unexpected association')
   token.handle=handle
   this.finalizers.add(handle.completed)
   if(!token.live)this.finish(a)
   notify()
   const result=await handle.completed.finally(()=>this.finalizers.delete(handle.completed))
   state.status=result.interrupted?'Review Studio':'Finalized'
   if(!result.interrupted)state.finalizedAt=Date.now()
  }catch{
   state.status=state.id?'Review Studio':'Unavailable'
   s.issues.push('Check Studio source, storage, capture preferences and protected workloads.')
   if(a.state==='Running'&&s.stage!=='Recovery required')s.stage='Degraded session'
  }
  this.pending.delete(a)
  if(state.status==='Review Studio')s.stage='Recovery required'
  else if(s.stage==='Finalizing')s.stage=a.state==='Exited'?'Completed':'Degraded session'
  notify()
 }
 finish(a:Activity){
  const token=this.pending.get(a),s=a.session
  if(!token||!s?.capture)return
  token.live=false
  if(s.capture.status==='Finalizing'){
   if(s.stage!=='Recovery required')s.stage='Finalizing'
   return
  }
  if(token.handle&&token.handle.id===s.capture.id){
   s.capture.status='Finalizing'
   if(s.stage!=='Recovery required')s.stage='Finalizing'
   void token.handle.stop().catch(()=>{
    if(s.capture?.status==='Finalizing'){s.capture.status='Review Studio';s.stage='Recovery required';token.notify()}
   })
  }
 }
}
