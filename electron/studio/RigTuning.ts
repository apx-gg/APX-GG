import {stat} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import type {StudioSystemInfo} from '../../src/studio/types.ts'
import {revision,validateProfile,transition,type Transaction,type Adapter,type Archive,type Command,type View} from '../../src/rig/tuning.ts'
import {readRecoverableJson,writeRecoverableJson} from './studioConfigFile.ts'

export function fingerprint(system:StudioSystemInfo){
 const adapters=(system.gpuAdapters??[]).map(g=>[g.name,g.driver]).sort()
 const ram=system.hardwareDetails?.memoryModules??[]
 const details=[revision,system.platform,system.architecture,system.operatingSystem,system.cpuModel,system.cpuManufacturer,
  system.logicalCores,system.physicalCores,system.memoryTotalBytes,ram,adapters,
  system.hardwareDetails?.gpus?.map(g=>[g.vendorId,g.deviceId,g.driver]).sort(),system.hardwareDetails?.motherboard?.biosVersion]
 return {key:createHash('sha256').update(JSON.stringify(details)).digest('hex'),
  complete:!!(system.cpuModel&&system.memoryTotalBytes&&ram.length&&adapters.length&&adapters.every(([name,driver])=>name&&driver))}
}
type Probe=(file:string)=>Promise<boolean>
const probe:Probe=async file=>process.platform==='win32'&&!!process.env.SystemRoot&&
 (await stat(join(process.env.SystemRoot,'System32',file))).isFile()
export class VendorAdapter{
 private controller?:AbortController
 private loading?:Promise<Adapter>
 private inspect:Probe
 private timeout:number
 constructor(inspect=probe,timeout=1500){this.inspect=inspect;this.timeout=timeout}
 initialize(name:string,file:string,applicable:boolean,driver:boolean):Promise<Adapter>{
  if(this.loading)return this.loading
  const controller=this.controller=new AbortController()
  this.loading=new Promise(resolve=>{
   const finish=(status:Adapter['status'],detail:string)=>{
    clearTimeout(timer)
    controller.signal.removeEventListener('abort',stop)
    resolve({name,status,detail})
   }
   const stop=()=>finish('Unavailable','Probe cancelled')
   const timer=setTimeout(()=>finish('Error','Probe timed out'),this.timeout)
   controller.signal.addEventListener('abort',stop)
   if(!applicable)return finish('Not applicable','No matching device in inventory')
   if(!driver)return finish('Unavailable','Matching driver version unavailable')
   void Promise.resolve().then(()=>this.inspect(file)).then(found=>finish(found?'Detected':'Missing',
    found?'System32 file present. API compatibility unverified.':'No System32 provider found. Other locations unverified.')).catch(e=>{
     if(e?.code==='ENOENT')finish('Missing','No System32 provider found. Other locations unverified.')
     else if(['EPERM','EACCES'].includes(e?.code))finish('Denied','Provider inspection denied')
     else finish('Error','Provider inspection failed')
    })
  })
  return this.loading
 }
 shutdown(){this.controller?.abort();this.loading=undefined;this.controller=undefined}
}
export async function adapters(s:StudioSystemInfo,inspect=probe){
 const definitions:[string,string,RegExp][]=[
  ['NVIDIA NVAPI','nvapi64.dll',/nvidia/i],['NVIDIA NVML','nvml.dll',/nvidia/i],
  ['AMD ADLX','amdadlx64.dll',/radeon|amd/i],['Intel IGCL','ControlLib.dll',/intel/i]
 ]
 const gpu=await Promise.all(definitions.map(async([name,file,pattern])=>{
  const matching=s.gpuAdapters?.filter(g=>pattern.test(g.name))??[]
  const adapter=new VendorAdapter(inspect)
  try{return await adapter.initialize(name,file,matching.length>0,matching.every(g=>!!g.driver))}
  finally{adapter.shutdown()}
 }))
 const cpu:Adapter[]=['AMD Ryzen Master Monitoring SDK','Intel XTU'].map((name,i)=>({name,
  status:(i?/intel/i:/amd/i).test(s.cpuModel??'')?'Unavailable':'Not applicable',detail:'No licensed API integration enabled.'}))
 return [...gpu,...cpu]
}
export class RigTuning{
 private state:Archive={version:1,disabled:false,profiles:[],transactions:[]}
 private file:string
 private tail:Promise<unknown>=Promise.resolve()
 private fault=false
 constructor(root:string){this.file=join(root,'rig-tuning-v1.json')}
 get pending(){return this.state.transactions.some(t=>['applying','verified','restoring','conflict','recovery'].includes(t.phase))}
 profiles(){return structuredClone(this.state.profiles)}
 get unavailable(){return this.fault}
 async initialize(){
  try{
   const stored=await readRecoverableJson(this.file) as Archive|null
   if(!stored)return
   if(stored.version!==revision||typeof stored.disabled!=='boolean'||!Array.isArray(stored.profiles)||
    !Array.isArray(stored.transactions)||stored.profiles.length>40||stored.transactions.length>100||
    !stored.profiles.every(p=>validateProfile(p))||!stored.transactions.every(t=>t?.checks&&typeof t.id==='string'&&
    ['review','authorized','applying','verified','restoring','restored','cancelled','conflict','recovery'].includes(t.phase)))throw Error()
   this.state=stored
   if(stored.transactions.some(t=>['review','authorized','applying','verified','restoring'].includes(t.phase)))
    await this.commit({...stored,transactions:this.interrupt('interrupt')})
  }catch{this.fault=true}
 }
 private interrupt(action:'interrupt'|'cancel'){
  return this.state.transactions.map(t=>['review','authorized','applying','verified','restoring'].includes(t.phase)?transition(t,action,Date.now()):t)
 }
 private serialize<T>(task:()=>Promise<T>){
  const op=this.tail.then(task)
  this.tail=op.catch(()=>{})
  return op
 }
 private async commit(next:Archive){
  await writeRecoverableJson(this.file,next)
  this.state=next
 }
 // Internal journal boundary for future verified providers. Not exposed over IPC.
 checkpoint(tx:Transaction){
  return this.serialize(async()=>{
   if(!tx.id||!Number.isFinite(tx.at)||!tx.checks||this.state.transactions.some(t=>t.id===tx.id||['review','authorized'].includes(t.phase)))throw Error('Invalid or conflicting journal entry')

  if(this.fault||this.state.disabled||this.pending||tx.phase!=='review')throw Error('Tuning is locked')
  await this.commit({...this.state,transactions:[structuredClone(tx),...this.state.transactions].slice(0,100)})
  })
 }
 // This records supplied evidence only. It cannot issue a device command.
 advance(id:string,action:Parameters<typeof transition>[1],now:number,value:number,identity:string,occupied:boolean){
  return this.serialize(async()=>{
   const tx=this.state.transactions.find(t=>t.id===id)
   if(!tx||this.fault)throw Error('Missing transaction')
   if((action==='begin'||action==='approve')&&(occupied||this.state.disabled))throw Error('Owner unavailable')
   const next=transition(tx,action,now,value,identity)
   await this.commit({...this.state,transactions:this.state.transactions.map(t=>t===tx?next:t)})
   return next.phase
  })
 }
 command(cmd:Command,system:StudioSystemInfo,occupied:boolean):Promise<View>{
  return this.serialize(async()=>{
   if(this.fault)throw Error('Tuning journal unreadable. Tuning locked. Preserve local recovery files.')
   const hardware=fingerprint(system),a=this.state
   if(cmd.kind==='disable'||cmd.kind==='cancel')await this.commit({...a,disabled:cmd.kind==='disable'||a.disabled,transactions:this.interrupt('cancel')})
   else if(cmd.kind==='reset'){
    if(this.pending)throw Error('Review pending recovery first.')
    await this.commit({...a,disabled:false})
   }else if(cmd.kind==='save'){
    if(cmd.expected!==hardware.key||a.profiles.length>=40||typeof cmd.name!=='string'||'settings' in cmd)throw Error('Incompatible profile or full archive')
    const p={id:randomUUID(),hardware,kind:cmd.type,name:cmd.name.trim(),at:Date.now(),settings:{}}
    if(!validateProfile(p))throw Error('Invalid profile')
    await this.commit({...a,profiles:[p,...a.profiles]})
   }else if(cmd.kind==='remove')await this.commit({...a,profiles:a.profiles.filter(p=>p.id!==cmd.id)})
   else if(cmd.kind!=='inspect')throw Error('Physical tuning is disabled')
   return {hardware,archive:structuredClone(this.state),adapters:await adapters(system),occupied}
  })
 }
}

