import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {access,writeFile,rm} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {readRecoverableJson,writeRecoverableJson} from './studioConfigFile.ts'
import {inspectNative,power,preview,shellProbe,expected} from './CenterNative.ts'
import {approved,eligibleApp,checkPolicy,knobs,trialMatches,validateDisplay,type CenterCommand,type CenterState,type CenterEntry,type Trial} from '../../src/rig/center.ts'
import type {SystemAuditPowerPlan,SystemConfigurationSnapshot} from '../../src/rig/systemAudit.ts'
import type {RigProcessInfo} from '../../src/rig/processes.ts'
import type {RigGameProfile} from '../../src/rig/gameProfiles.ts'

type Providers={
 audit:()=>Promise<SystemConfigurationSnapshot>
 profiles:()=>Promise<RigGameProfile[]>
 processes:()=>RigProcessInfo[]
 blocked:()=>boolean
 approve:(detail:string,timed?:boolean)=>Promise<boolean>
 receipts:(entries:CenterEntry[])=>void
}
export class RigCenter{
 private state:CenterState={entries:[],trials:[],rules:[]}
 private file:string
 private api:Providers
 private native:typeof inspectNative
 private display:typeof preview
 private run:typeof power
 private pending?:ReturnType<RigCenter['execute']>
 busy=false
 constructor(root:string,api:Providers,native=inspectNative,run=power,display=preview){
  this.display=display
  this.file=join(root,'rig-center.json')
  this.api=api;this.native=native;this.run=run
 }
 async initialize(){
  const data=await readRecoverableJson(this.file) as CenterState|null
  if(data&&Array.isArray(data.entries)&&Array.isArray(data.trials)&&Array.isArray(data.rules))this.state=data
  for(const e of this.state.entries)if(!e.end){
   e.end=Date.now();e.result='Interrupted. Inspect Windows before retrying. No automatic changes.';e.recovery=true
  }
  if(data)await this.save()
 }
 private async save(){
  await writeRecoverableJson(this.file,this.state)
  this.api.receipts(this.state.entries.map(e=>({...e})))
 }
 private idle(){
  if(this.api.blocked())throw Error('Finish gameplay, capture, calls and other operations first.')
 }
 private async record(action:string,before:string,requested:string,work:()=>Promise<string>,profile?:string){
  this.idle()
  const entry:CenterEntry={action,before,requested,at:Date.now(),profile,result:'Pending'}
  this.state.entries=[entry,...this.state.entries].slice(0,150)
  await this.save()
  try{
   this.idle()
   entry.result=await work()
   entry.recovery=/unresolved/.test(entry.result)
   if(!entry.recovery&&!/Restoration|declined|pending/.test(entry.result))entry.applied=requested
  }catch{
   entry.result='Unverified. Check permissions and inspect current state before retrying.'
   entry.recovery=true
   throw Error(entry.result+' '+requested)
  }finally{entry.end=Date.now();await this.save()}
 }
 owns(id:string){return this.state.trials.some(t=>t.guid===id)}
 async certify(plans:SystemAuditPowerPlan[],source:string,active:string){
  for(const plan of plans)delete plan.trial
  const trials=this.state.trials.filter(t=>plans.some(p=>p.guid===t.guid))
  if(!trials.length)return []
  const ids=[...new Set(trials.flatMap(t=>[t.original,t.guid]))].filter(id=>plans.some(p=>p.guid===id))
  const {info}=await this.native(ids,false)
  return trials.filter(t=>{
   const base=info.policies.find(p=>p.guid===t.original)
   const copy=info.policies.find(p=>p.guid===t.guid)
   const plan=plans.find(p=>p.guid===t.guid)
   if(!plan||plan.name!==t.name||!trialMatches(t,base,copy))return false
   checkPolicy(info,base,t)
   if(t.source===source&&active===t.original)plan.trial=t
   return true
  })
 }
 async guard(from:string,to:string,trial?:Trial){
  if(this.busy)throw Error('Optimization Center operation in progress.')
  const prior=this.state.trials.find(t=>t.guid===from)
  if(prior&&prior.original===to){
   const [base,copy]=(await this.native([to,from],false)).info.policies
   if(!trialMatches(prior,base,copy))throw Error('Configuration conflict. Review both policies before restoring.')
   return
  }
  if(!this.owns(to)&&!trial)return
  const a=await this.api.audit()
  const plans=a.availablePowerPlans.value??[]
  await this.certify(plans,a.powerSource.value??'',from)
  const actual=plans.find(p=>p.guid===to)?.trial
  if(!actual||!trial||JSON.stringify(actual)!==JSON.stringify(trial))throw Error('Processor trial changed or missing authorization.')
 }
 command(cmd:CenterCommand){
  if(this.pending)return cmd.kind==='inspect'?this.pending:Promise.reject(Error('Center is busy.'))
  return this.pending=this.execute(cmd).finally(()=>{this.pending=undefined})
 }
 private async execute(cmd:CenterCommand){
  this.busy=cmd.kind!=='inspect'
  try{
   if(cmd.kind!=='inspect'){
    this.idle()
    await this.change(cmd)
   }
   const audit=await this.api.audit()
   const id=audit.activePowerPlan.value?.guid
   const {info}=await this.native(id?[id]:[])
   return {info,audit,state:this.state}
  }finally{this.busy=false}
 }
 private async change(c:Exclude<CenterCommand,{kind:'inspect'}>){
  const api=this.api
  if(c.kind==='forget'){
   this.state.rules=this.state.rules.filter(r=>r.profile!==c.profile||r.path!==c.path)
   await this.save();return
  }
  if(c.kind==='rule'||c.kind==='close'){
   const profiles=await api.profiles(),p=api.processes().find(v=>v.pid===c.pid)
   if(!profiles.some(g=>g.id===c.profile)||!p||!eligibleApp(p,profiles))throw Error('Protected or unavailable process.')
   if(c.kind==='rule'){
    if(typeof c.exception!=='boolean')throw Error('Invalid rule')
    const rest=this.state.rules.filter(r=>r.profile!==c.profile||r.path!==p.executablePath)
    if(rest.length>=100)throw Error('Remove a rule first.')
    this.state.rules=[...rest,{profile:c.profile,name:p.name,path:p.executablePath!,exception:c.exception}]
    await this.save();return
   }
   if(!approved(p,profiles,this.state.rules,c.profile)||c.startedAt!==p.startedAt)throw Error('Approval missing or excluded.')
   if(!await api.approve('Ask '+p.executablePath+' (PID '+p.pid+') to close? Save work first. Playback may stop. APX cannot undo closure.'))return
   return this.record('Graceful close',p.name+' PID '+p.pid,'Close window',async()=>{
    if(!approved(p,await api.profiles(),this.state.rules,c.profile))throw Error()
    this.idle()
    return shellProbe<string>(`
$p=[Diagnostics.Process]::GetProcessById($arg.pid)
if($p.Path -ne $arg.path -or $p.StartTime.ToUniversalTime().ToString('o') -ne $arg.start -or !$p.MainWindowHandle -or !$p.CloseMainWindow()){throw 'Refused'}
if($p.WaitForExit(2000)){'"Exit verified"'}else{'"Request sent, exit pending"'}
`,{pid:p.pid,path:p.executablePath,start:p.startedAt},6000,false)
   },c.profile)
  }
  if(c.kind==='refresh'){
   const d=validateDisplay((await this.native([])).info.screens,c.screen,c.hz,api.blocked())
   if(!await api.approve('Preview '+c.hz+' Hz instead of '+d.hz+' Hz on '+d.device+'? Screen may blank. Reverts after 15 seconds unless kept.'))return
   return this.record('Display preview',d.device+' '+d.hz+' Hz',c.hz+' Hz',async()=>{
    const token=this.file+'.'+randomUUID()
    let done=false
    const job=this.display(d,c.hz,token).finally(()=>{done=true})
    const watch=async()=>{
     let armed=false
     while(!done){
      if(!armed&&await access(token+'.test').then(()=>true,()=>false)){
       armed=true
       await writeFile(token+'.arm',api.blocked()?'cancel':'preview',{flag:'wx'})
      }
      if(await access(token+'.ready').then(()=>true,()=>false)){
       const keep=!api.blocked()&&await api.approve('Keep '+c.hz+' Hz for this desktop session?',true)
       if(!done)await writeFile(token,keep&&!api.blocked()?'keep':'undo',{flag:'wx'})
       break
      }
      await delay(200)
     }
    }
    try{await Promise.allSettled([job,watch()]);return await job}
    finally{for(const path of [token,token+'.ready',token+'.test',token+'.arm'])await rm(path,{force:true})}
   })
  }
  const a=await api.audit(),active=a.activePowerPlan.value?.guid,plans=a.availablePowerPlans.value
  if(!active||!plans||!plans.some(p=>p.active&&p.guid===active))throw Error('No verified active plan.')
  const unchanged=async()=>{
   const fresh=await api.audit()
   this.idle()
   if(fresh.activePowerPlan.value?.guid!==active)throw Error('Plan ownership changed')
   return fresh.availablePowerPlans.value??[]
  }
  if(c.kind==='remove'){
   const t=this.state.trials.find(t=>t.guid===c.guid)
   if(!t||t.guid===active||!await api.approve('Permanently delete inactive '+t.name+' '+t.guid+'? Existing evidence will no longer authorize it.'))return
   return this.record('Remove trial',t.name+' '+t.guid,'Remove copy',async()=>{
    const copy=(await this.native([t.guid],false)).info.policies[0]
    if(copy?.digest!==t.digest||!(await unchanged()).some(p=>p.guid===t.guid&&!p.active&&p.name===t.name))throw Error()
    await this.run('/delete',t.guid)
    if((await unchanged()).some(p=>p.guid===t.guid))throw Error()
    this.state.trials=this.state.trials.filter(v=>v!==t)
    return 'Removal verified'
   })
  }
  if(c.kind!=='prepare'||this.owns(active)||active!==c.original||plans.length>=12||this.state.trials.length>=4)throw Error('Requires original active plan and space for a copy.')
  const {setting,value,source}=c
  const {info,raw}=await this.native([active],false)
  const base=info.policies[0],before=checkPolicy(info,base,c)
  const guid=randomUUID(),name='APX trial '+source+' '+setting+' '+before+' to '+value
  const t:Trial={setting,value,source,guid,name,original:active,before,baseDigest:base.digest,digest:expected(raw[0].raw,c)}
  if(!await api.approve('Create inactive '+name+' from '+active+'? Only '+knobs[setting].label+' changes. Activation requires separate review. Heat, noise and battery use may change.'))return
  return this.record('Prepare processor trial',active,name+' '+guid,async()=>{
   const verify=async(copyDigest?:string)=>{
    const [b,p]=(await this.native(copyDigest?[active,guid]:[active],false)).info.policies
    const list=await unchanged()
    if(b?.digest!==t.baseDigest||copyDigest&&(p?.digest!==copyDigest||!list.some(v=>v.guid===guid&&!v.active)))throw Error()
    return list
   }
   await verify()
   await this.run('/duplicatescheme',active,guid)
   await verify(base.digest)
   await this.run(source==='ac'?'/setacvalueindex':'/setdcvalueindex',guid,'SUB_PROCESSOR',knobs[setting].guid,String(value))
   await verify(t.digest)
   await this.run('/changename',guid,name)
   if(!(await verify(t.digest)).some(v=>v.guid===guid&&v.name===name))throw Error()
   this.state.trials.push(t)
   return 'Inactive copy verified. Original still active.'
  })
 }
}

