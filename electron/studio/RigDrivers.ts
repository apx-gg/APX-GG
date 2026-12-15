import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {shellProbe} from './CenterNative.ts'
import {readRecoverableJson,writeRecoverableJson} from './studioConfigFile.ts'
import {clean,parseDriver,links,comparisons,freshCache,type Snapshot,type Offer,type View,type Archive,type Command} from '../../src/rig/drivers.ts'
import type {LabRun} from '../../src/rig/lab.ts'

const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export async function inventory(){
 const data=await shellProbe<{os:string;rows:Record<string,unknown>[]}>(`
 $os=Get-CimInstance Win32_OperatingSystem
 $rows=@(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceClass -in 'DISPLAY','PROCESSOR','NET','MEDIA','AUDIOENDPOINT','HDC','SCSIADAPTER','SYSTEM','USB','BLUETOOTH' } |
 Select-Object DeviceID,DeviceClass,DeviceName,Description,HardwareID,DriverVersion,DriverProviderName,IsSigned,@{n='Installed';e={if($_.InstallDate){$_.InstallDate.ToUniversalTime().ToString('o')}}})
 @{os=($os.Caption+' '+$os.BuildNumber);rows=$rows}|ConvertTo-Json -Depth 4 -Compress
 `,{},15000,false)
 const devices=data.rows.flatMap(v=>{
  const row=parseDriver(v,clean(v.DeviceID)?digest(clean(v.DeviceID).toUpperCase()):'')
  return row?[row]:[]
 }).sort((a,b)=>a.id.localeCompare(b.id))
 if(!devices.length||devices.length>1024||new Set(devices.map(d=>d.id)).size!==devices.length)throw Error('Incomplete inventory')
 const os=clean(data.os)+' '+process.arch
 return {at:Date.now(),os,devices,hardware:digest(devices.map(d=>[d.id,d.hardware,d.name])),
  software:digest([os,devices.map(d=>[d.id,d.provider,d.version,d.signed])])}
}

// Search only locally cached Windows Update metadata. No downloader or installer.
export async function localOffers(){
 const rows=await shellProbe<Record<string,unknown>[]>(`
 $searcher=(New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
 $searcher.Online=$false
 $result=$searcher.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
 if($result.ResultCode -ne 2){throw 'Incomplete local search'}
 $list=@(foreach($u in $result.Updates){
  @{hardware=$u.DriverHardwareID;title=$u.Title;beta=$u.IsBeta;optional=$u.BrowseOnly;recommended=$u.AutoSelectOnWebSites}
 })
 ConvertTo-Json -InputObject $list -Compress
 `,{},20000,false)
 return rows.slice(0,256).flatMap((r):Offer[]=>{
  const hardware=clean(r.hardware).toUpperCase(),title=clean(r.title)
  const version=title.match(/(?:^|\s)(\d+(?:\.\d+){2,3})$/)?.[1]
  if(!version||!hardware)return []
  return [{hardware,title,version,channel:r.beta===true||/\bbeta\b/i.test(title)?'Beta':r.optional===true?'Optional':r.recommended===true?'Recommended':'Unclassified'}]
 })
}
type Services={idle:()=>boolean;open:(url:string)=>Promise<void>;changed:()=>void;runs:()=>LabRun[];
 context:(cutoff:number)=>Promise<View['context']>;scan?:()=>Promise<Snapshot>;lookup?:()=>Promise<Offer[]>}
export class RigDrivers{
 private data:Archive={history:[],hours:24,keep:10,cutoff:0}
 private file:string
 private api:Services
 private busy=false
 private damaged=false
 private message=''
 constructor(root:string,api:Services){this.api=api;this.file=join(root,'rig-drivers-v1.json')}
 get cutoff(){return this.damaged?Number.MAX_SAFE_INTEGER:this.data.cutoff}
 async initialize(){
  try{
   const a=await readRecoverableJson(this.file) as Archive|null
   if(!a)return
   if(![5,10,20].includes(a.keep)||![6,24,72].includes(a.hours)||!Number.isSafeInteger(a.cutoff)||a.cutoff<0||
     !Array.isArray(a.history)||a.history.length>a.keep||a.history.some(s=>!Array.isArray(s.devices)||s.devices.length>1024||!Number.isFinite(s.at))||
     (a.cache&&!Array.isArray(a.cache.offers)))throw Error()
   this.data=a
  }catch{this.damaged=true;this.message='Driver history unavailable. Adaptive evidence locked.'}
 }
 async command(cmd:Command):Promise<View>{
  if(this.busy)throw Error('Driver operation in progress')
  this.busy=true
  try{
   if(this.damaged&&cmd.kind!=='clear')return await this.view()
   const a=this.data,now=Date.now()
   if(cmd.kind==='open'){
    if(typeof cmd.vendor!=='string'||!Object.hasOwn(links,cmd.vendor))throw Error('Unsupported source')
    await this.api.open(links[cmd.vendor])
   }else if(cmd.kind==='clear'){
    this.data={hours:a.hours,keep:a.keep,history:[],cutoff:now}
    await this.save(true);this.damaged=false;this.api.changed();this.message='History and cached offers deleted. Retest before adaptive use.'
   }else if(cmd.kind==='settings'){
    if(![5,10,20].includes(cmd.keep)||![6,24,72].includes(cmd.hours))throw Error('Invalid limits')
    a.hours=cmd.hours;a.keep=cmd.keep;a.history=a.history.slice(0,a.keep)
    await this.save(true)
   }else if(cmd.kind==='offers'){
    if(!a.history.length)this.message='Scan installed drivers first.'
    else if(freshCache(a,now))this.message='Using cached local Windows Update results.'
    else if(!this.api.idle())this.message='Check deferred until idle.'
    else try{
     const offers=await (this.api.lookup??localOffers)()
     if(!this.api.idle())this.message='Check interrupted by another workload.'
     else{
      a.cache={at:Date.now(),key:a.history[0]!.software,offers:offers.filter(o=>a.history[0]!.devices.some(d=>d.hardware===o.hardware))}
      this.message='Offline Windows Update metadata checked. Catalog completeness and publication freshness unknown.'
      await this.save()
     }
    }catch{this.message='Local Windows Update source unavailable. Availability unknown.'}
   }else if(cmd.kind==='refresh'||cmd.kind==='view'){
    const old=a.history[0]
    if(cmd.kind==='refresh'||!old||now-(old.checked??old.at)>=a.hours*3600000){
     if(!this.api.idle())this.message='Scan deferred during gameplay, protected workloads or another transaction.'
     else{
      let s:Snapshot
      try{s=await (this.api.scan??inventory)()}catch{this.message='Inventory unavailable. Any displayed snapshot is historical.';return await this.view()}
      if(!this.api.idle()){this.message='Scan interrupted. Retry when idle.';return await this.view()}
      if(old&&old.hardware===s.hardware&&old.software===s.software)a.history[0]={...s,at:old.at,checked:s.at}
      else{
       if(old){a.cutoff=s.at;this.api.changed()}
       a.history=[s,...a.history].slice(0,a.keep);delete a.cache
      }
      this.message='Local inventory refreshed.'
      await this.save()
     }
    }
   }else throw Error('Invalid driver command')
   return await this.view()
  }finally{this.busy=false}
 }
 private async save(privacy=false){
  try{await writeRecoverableJson(this.file,this.data);if(privacy)await writeRecoverableJson(this.file,this.data)}
  catch{this.damaged=true;this.message='Driver history write failed. Adaptive evidence locked.';throw Error(this.message)}
 }
 private async view():Promise<View>{
  const {cache,...a}=this.data
  const runs=this.api.runs()
  const impact=a.history.slice(1).flatMap((older,i)=>comparisons(older,a.history[i]!,runs,a.history[i-1]?.at??Date.now()))
  return {...a,message:this.message,impact,offers:freshCache(this.data,Date.now())?cache!.offers:[],cachedAt:cache?.at,
   context:await this.api.context(this.cutoff)}
 }
}

