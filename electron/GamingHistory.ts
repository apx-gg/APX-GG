import {readFileSync,lstatSync} from 'node:fs'
import {writeFile,rename} from 'node:fs/promises'
import {installationIdentity} from '../src/rig/installedGames.ts'
import type {Activity} from '../src/library/launch.ts'
import type {RigGameProfile} from '../src/rig/gameProfiles.ts'
import {defaults,ingest,privacy,prune,update,type Store,type Command} from '../src/library/gaming.ts'

function validTime(value:number){
 return Number.isSafeInteger(value)&&value>=0&&Number.isFinite(new Date(value).getTime())
}

export class GamingHistory{
 private data:Store={prefs:{...defaults},rows:[]}
 private since=Date.now()
 private seen=new Set<string>()
 private dirty=false
 private writing?:Promise<void>
 private failed=false
 private invalid=false
 private file:string
 private notify:(id?:string)=>void
 constructor(file:string,notify:(id?:string)=>void=()=>{}){
  this.file=file;this.notify=notify
  try{
   const stat=lstatSync(file)
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8000000)throw Error()
   const raw:Store=JSON.parse(readFileSync(file,'utf8'))
   if(!Array.isArray(raw.rows)||raw.rows.length>500)throw Error()
   for(const r of raw.rows){
    if(!r||!['Active','Completed','Interrupted'].includes(r.state)||![r.name,r.id,r.game,r.profile,r.installation,r.note,r.launch].every(x=>typeof x==='string')||
      !validTime(r.start)||(r.state==='Completed'&&r.end===undefined)||
      (r.end!==undefined&&(!validTime(r.end)||r.end<r.start))||!Array.isArray(r.events)||r.events.length>40||!Array.isArray(r.omit)||
      r.events.some(e=>!e||typeof e.text!=='string'||!validTime(e.at)))throw Error()
   }
   this.data={prefs:privacy(raw.prefs),rows:raw.rows}
   const changed=raw.rows.some(r=>r.state==='Active')
   for(const r of raw.rows)if(r.state==='Active')r.state='Interrupted'
   prune(this.data,Date.now())
   if(changed||raw.rows.length!==this.data.rows.length)this.save()
  }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')this.invalid=true}
 }
 get performance(){return this.data.prefs.performance}
 preferences(){
  if(this.invalid)throw Error('Unreadable session preferences')
  return {...this.data.prefs}
 }
 get tracking(){return this.data.prefs.tracking}
 observe(history:Activity[],profiles:RigGameProfile[]){
  if(!this.tracking||this.invalid)return
  let changed=false,recap:string|undefined
  const ids=new Set<string>()
  const index=new Map(this.data.rows.map(r=>[r.id,r]))
  for(const a of history){
   const s=a.session
   if(!s?.confirmed)continue
   ids.add(s.id)
   const prior=index.get(s.id)
   if(!prior&&this.seen.has(s.id))continue
   if(prior&&prior.state!=='Active'&&prior.studio===s.capture?.status&&prior.rig===s.rig?.id)continue
   const profile=profiles.find(p=>p.id===a.profile)
   if(!profile&&!prior)continue
   const ending=prior?.state==='Active'&&a.state==='Exited'
   const link=profile?.launcherAssociations?.[0]
   const game=prior?.game??profile?.libraryGameId??(link&&(a.game===a.profile||a.game.startsWith('steam-'))?installationIdentity(link.launcher,link.id):a.game)
   if(ingest(this.data,a,game,profile?.name??prior!.name,this.since)){
    changed=true
    if(ending&&prior?.end&&this.data.prefs.notify)recap=s.id
   }
  }
  this.seen=ids
  if(changed){prune(this.data,Date.now());this.save();this.notify(recap)}
 }
 async command(cmd:Command){
  if(this.invalid)throw Error('Session history unreadable. Original file retained.')
  const before=this.data.rows.length,was=this.tracking
  if(!cmd||typeof cmd!=='object')throw Error('Invalid session operation')
  update(this.data,cmd,Date.now())
  if(!was&&this.tracking)this.since=Date.now()
  if(cmd.action!=='list'||before!==this.data.rows.length||this.failed)this.save()
  await this.flush()
  if(this.failed)throw Error('History write failed')
  return structuredClone(this.data)
 }
 private save(){
  this.dirty=true
  if(this.writing)return
  this.writing=this.commit().finally(()=>{this.writing=undefined;if(this.dirty)this.save()})
 }
 private async commit(){
  while(this.dirty){
   this.dirty=false
   const temp=this.file+'.'+crypto.randomUUID()
   try{
    await writeFile(temp,JSON.stringify(this.data),{flag:'wx',mode:0o600,flush:true})
    await rename(temp,this.file)
    this.failed=false
   }catch{this.failed=true}
  }
 }
 async flush(){while(this.writing)await this.writing}
}
