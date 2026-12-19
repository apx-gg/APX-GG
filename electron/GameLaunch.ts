import {rigObservation} from './LaunchRig.ts'
import type {RigGameSession} from '../src/rig/gameBoost.ts'
import {interruptedSession} from '../src/library/session.ts'
import {LaunchSessions,type Controls} from './LaunchSessions.ts'
import {plain,type Actions} from '../src/library/profiles.ts'
import {active,adapter,directSteamPlay,request,running,type Activity,type Phase} from '../src/library/launch.ts'
import {locationKey,steam} from '../src/library/registry.ts'
import {gamePath,LaunchError,same,type validateGame} from './gameAdapters.ts'
import type {RigGameProfile as Profile} from '../src/rig/gameProfiles.ts'
import type {RigProcessMonitor} from './studio/RigProcessMonitor.ts'
type Snapshot=ReturnType<RigProcessMonitor['snapshot']>
type Plan=Awaited<ReturnType<typeof validateGame>>
type Ports={
 monitor:Pick<RigProcessMonitor,'snapshot'|'subscribe'|'setActive'>
 validate:(p:Profile)=>Promise<Plan>
 manage?:(stop:()=>void)=>Promise<void>
 revision?:()=>number
 disabled?:()=>boolean
 rig?:()=>RigGameSession[]
 approve?:(p:Profile,plan:Plan,options:Actions,named?:string)=>Promise<boolean>
 confirmSession?:(p:Profile,action:string,options?:Actions)=>Promise<boolean>
 controls?:Omit<Controls,"journal"> & {journal:(rows:Activity[])=>void}
 confirm:(p:Profile,plan:Plan,options:Actions)=>Promise<boolean>
 openSteam:()=>Promise<void>
 invoke:(plan:Plan)=>Promise<void>
 visible:()=>boolean
 publish:(history:Activity[])=>void
 now:()=>number
}
function canonical(p:Profile){
 const link=p.launcherAssociations?.find(a=>a.launcher==='steam')
 return link?Object.keys(steam).find(k=>steam[k]===link.id)??'steam-'+link.id:p.libraryGameId??p.id
}
function paths(p:Profile){
 return [p.primaryExecutablePath,...p.associatedExecutablePaths??[]].filter((file):file is string=>!!file&&gamePath(file,p.installationDirectory??''))
}
export function evidence(p:Profile,s:Snapshot,profiles:Profile[]){
 if(!s.available||s.stale||!s.fullIdentity||!s.sampledAt||s.truncated)return 'unknown'
 const files=paths(p)
 if(!files.length)return 'unknown'
 const exact=s.processes.filter(r=>r.executablePath&&files.some(f=>same(f,r.executablePath!)))
 if(exact.length){
  if(exact.some(r=>profiles.some(other=>other.id!==p.id&&paths(other).some(f=>same(f,r.executablePath!)))))return 'unknown'
  const times=exact.map(r=>Date.parse(r.startedAt??'')).filter(n=>n>0&&n<=s.sampledAt!)
  return {start:times.length?Math.min(...times):null}
 }
 return s.processes.some(r=>!r.executablePath&&files.some(f=>same(f.split('\\').at(-1)!.slice(0,-4),r.name.replace(/\.exe$/i,''))))?'unknown':'absent'
}
export class GameLaunch {
 restore(rows:unknown){
  if(!Array.isArray(rows))return
  for(const r of rows.slice(0,100)){
   if(!r||!['Ready','Unavailable','Validating','Launch requested','Launcher starting','Awaiting game','Running','Already running','Exited','Failed','Timed out','Cancelled','Status unknown'].includes(r.state))continue
   const p=this.profiles.find(x=>x.id===r.profile&&locationKey(x)===r.installation)
   if(!p||!Number.isSafeInteger(r.observed)||![r.requested,r.started,r.exited,r.observed].every(n=>n===null||Number.isSafeInteger(n)&&n>0&&n<=this.ports.now()))continue
   const interrupted=running(r.state)||active(r.state)
   const session=interrupted||['Finalizing','Restoring','Recovery required'].includes(r.session?.stage)?interruptedSession(r.session):undefined
   this.history.push({session,profile:p.id,game:canonical(p),installation:r.installation,requested:r.requested,started:r.started,exited:r.exited,observed:r.observed,state:interrupted?'Status unknown':r.state,reason:interrupted?'Previous monitoring interrupted. Process-local session leases expired. Check APX settings.':typeof r.reason==='string'?r.reason.slice(0,180):''})
  }
 }
 private sessions?:LaunchSessions
 private ports:Ports
 private profiles:Profile[]=[]
 private tracking=false
 private linkPerformance=false
 registered(){return this.profiles}
 track(enabled:boolean,performance=false){
  this.linkPerformance=enabled&&performance
  if(!enabled&&this.tracking){
   for(const [key,a] of this.observed){
    if(a.requested!==null||a.session?.approved)continue
    this.observed.delete(key);this.missing.delete(key)
    this.mark(a,'Status unknown','Automatic observation disabled.')
   }
  }
  this.tracking=enabled
  if(enabled&&this.profiles.length&&!this.stopped)this.watch(12000)
  else if(!this.observed.size&&!this.pending)this.release()
 }
 private history:Activity[]=[]
 private observed=new Map<string,Activity>()
 private missing=new Map<string,number>()
 private timer?:NodeJS.Timeout
 private until=0
 private renew=0
 private last=-Infinity
 private lastRead=-Infinity
 private unsubscribe:()=>void
 private pending?:Activity
 private dispatching=false
 private exactPid=new WeakMap<Activity,number>()
 private revisions=new WeakMap<Activity,number|undefined>()
 private refreshRig(a:Activity){
  try{this.rigChanged(this.ports.rig?.()??[])}
  catch{a.session?.issues.push('My Rig status unavailable')}
 }
 rigChanged(rows:RigGameSession[]){
  if(this.stopped)return
  let changed=false
  for(const a of this.history){
   if(!a.session||(!a.session.plan?.monitor&&!this.linkPerformance)||(!running(a.state)&&(!a.session.rig||a.session.rig.ended&&a.session.rig.restoration!=='pending')))continue
   const next=rigObservation(a,rows,this.exactPid.get(a))
   if(next&&JSON.stringify(next)!==JSON.stringify(a.session.rig)){a.session.rig=next;changed=true}
  }
  if(changed)this.ports.publish(this.snapshot())
 }
 private managing=false
 private stopped=false
 private emergency(){
  for(const a of this.history){
   if(!a.session||!(active(a.state)||running(a.state)||a.session.stage==='Recovery required'))continue
   this.sessions?.stop(a)
   a.session.issues.push('Automation disabled')
  }
  this.ports.publish(this.snapshot())
 }
 constructor(ports:Ports){
  this.ports=ports
  if(ports.controls)this.sessions=new LaunchSessions({...ports.controls,
   notify:()=>ports.publish(this.snapshot()),
   eligible:a=>{
    if(this.stopped||this.observed.size!==1||this.observed.get(a.profile)!==a)return false
    const sample=ports.monitor.snapshot()
    return this.profiles.every(p=>{
     const status=evidence(p,sample,this.profiles)
     return p.id===a.profile?typeof status==='object':status==='absent'
    })
   },journal:()=>ports.controls!.journal(this.snapshot())})
  this.unsubscribe=ports.monitor.subscribe(s=>this.sample(s))
 }
 configure(profiles:Profile[]){
  this.profiles=profiles
  for(const [id,a] of this.observed)if(!profiles.some(p=>p.id===id&&locationKey(p)===a.installation)){
   this.mark(a,'Status unknown','Registration changed. Review the installation.')
   this.observed.delete(id)
  }
  if(this.tracking)this.track(true,this.linkPerformance)
 }
 snapshot(){return structuredClone(this.history)}
 manual(key:'quiet'|'mode'){
  if(this.pending?.session?.approved){
   this.sessions?.stop(this.pending)
   this.pending.session.issues.push('Preferences changed. Pending automation cancelled.')
  }
  this.sessions?.manual(key)
  this.ports.publish(this.snapshot())
 }
 private create(p:Profile,requested:number|null){
  const a:Activity={state:'Ready',game:canonical(p),profile:p.id,installation:locationKey(p),requested,started:null,exited:null,observed:this.ports.now(),reason:''}
  this.history.unshift(a)
  this.history=this.history.filter((v,i)=>i<100||running(v.state)||active(v.state))
  return a
 }
 private mark(a:Activity,state:Phase,reason=''){
  a.state=state;a.reason=reason;a.observed=this.ports.now()
  if(this.pending===a&&!active(state))this.pending=undefined
  if(state==='Running'&&this.revisions.has(a)&&(this.ports.disabled?.()||this.revisions.get(a)!==this.ports.revision?.())){
   this.sessions?.stop(a)
   a.session?.issues.push('Authorization changed before process confirmation')
  }
  this.sessions?.update(a)
  if(a.session&&running(state)&&this.observed.size===1)a.session.primary=true
  this.ports.publish(this.snapshot())
 }
 private watch(ms:number){
  const now=this.ports.now()
  this.until=Math.max(this.until,now+ms)
  if(now>=this.renew){
   this.renew=now+6000
   this.ports.monitor.setActive(true,'library')
  }
  if(!this.timer){
   this.timer=setInterval(()=>this.tick(),1000)
   this.timer.unref()
  }
 }
 private release(){
  if(this.timer)clearInterval(this.timer)
  this.timer=undefined;this.renew=0;this.until=0
  this.ports.monitor.setActive(false,'library')
 }
 tick(){
  const now=this.ports.now()
  if(this.pending&&now-this.pending.requested!>=90000)this.mark(this.pending,'Timed out','Check the client for sign-in, updates or a game window before retrying.')
  if(this.ports.monitor.snapshot().stale&&this.observed.size){
   for(const a of this.observed.values())this.mark(a,'Status unknown','Process data became stale.')
   this.observed.clear()
  }
  if(this.tracking&&this.profiles.length)this.watch(12000)
  if(now>=this.until){
   for(const a of this.observed.values())this.mark(a,'Status unknown','Observation ended. Refresh status to check again.')
   this.observed.clear();this.missing.clear();this.release()
  }else this.watch(0)
 }
 private detect(p:Profile,start:number|null){
  this.missing.delete(p.id)
  const previous=this.observed.get(p.id)
  if(previous){
   if(!previous.started||!start||previous.started===start){
    // Only fresh, exact identity evidence extends a long-running game.
    this.watch(12000)
    return
   }
   this.observed.delete(p.id)
   this.mark(previous,'Status unknown','Process identity changed. Automation released.')
  }
  const a=this.pending?.profile===p.id?this.pending:this.create(p,null)
  a.started=start
  this.observed.set(p.id,a)
  const already=a.state==='Validating'||(start!==null&&a.requested!==null&&start<a.requested)
  const files=paths(p)
  const exact=this.ports.monitor.snapshot().processes.filter(r=>r.executablePath&&files.some(f=>same(f,r.executablePath!)))
  if(exact.length===1)this.exactPid.set(a,exact[0].pid)
  this.mark(a,already?'Already running':'Running')
  if((a.session?.plan?.monitor||this.linkPerformance)&&this.ports.rig)this.refreshRig(a)
  this.watch(4*60*60*1000)
 }
 private sample(s:Snapshot){
  if(!this.until||!s.available||s.stale||!s.fullIdentity||!s.sampledAt||this.stopped)return
  for(const p of this.profiles){
   const a=this.observed.get(p.id)
   const result=evidence(p,s,this.profiles)
   if(typeof result==='object')this.detect(p,result.start)
   else if(a&&result==='absent'){
    const missed=this.missing.get(p.id)
    if(!missed)this.missing.set(p.id,s.sampledAt)
    else if(s.sampledAt>missed){
     a.exited=s.sampledAt;this.observed.delete(p.id);this.missing.delete(p.id)
     this.mark(a,'Exited','Exit observed in consecutive process samples.')
     if(!this.observed.size&&!this.pending)this.until=this.ports.now()+2000
    }
   }else if(result==='unknown'){
    this.missing.delete(p.id)
    if(a&&this.ports.now()-a.observed>10000){
     this.observed.delete(p.id);this.mark(a,'Status unknown','Process identity unavailable.')
    }
   }
  }
 }
 async handle(raw:unknown){
  const cmd=request(raw),now=this.ports.now()
  if(this.stopped)throw Error('Service closed')
  if(cmd.action==='permissions'){
   if(!this.managing&&this.ports.visible()&&this.ports.manage){
    this.managing=true
    try{await this.ports.manage(()=>this.emergency())}finally{this.managing=false}
   }
   return this.snapshot()
  }
  const revision=this.ports.revision?.()
  const allowed=()=>!this.ports.disabled?.()&&revision===this.ports.revision?.()
  if(cmd.action==='observe')return this.snapshot()
  if(cmd.action==='status'){
   if(now-this.lastRead>=5000&&this.profiles.length&&this.ports.visible()){
    this.lastRead=now;this.watch(6000)
   }
   return this.snapshot()
  }
  const p=this.profiles.find(x=>x.id===cmd.profile&&locationKey(x)===cmd.installation)
  if(!p)throw Error('Refresh your registration')
  if(cmd.action==='release'||cmd.action==='primary'||cmd.action==='activate'){
   const row=this.history.find(x=>x.session?.id===cmd.sessionId&&x.profile===p.id&&x.installation===cmd.installation)
   if(!row?.session||!this.ports.visible()||!this.sessions||this.dispatching||this.pending||now-this.last<1000)throw Error('Session unavailable')
   const current=()=>this.observed.get(p.id)===row&&this.ports.visible()&&!this.stopped
   this.dispatching=true
   this.last=now
   try{
    if(cmd.action==='primary'&&current()){
     for(const other of this.observed.values())if(other.session)other.session.primary=other===row
    }else if(cmd.action==='release'){
     if(await this.ports.confirmSession?.(p,'release')&&(current()||row.session.stage==='Recovery required'&&row.session.changes.length))this.sessions.stop(row)
    }else if(cmd.action==='activate'&&allowed()&&cmd.options&&current()&&row.requested===null&&!row.session.approved){
     if(await this.ports.confirmSession?.(p,'activate',cmd.options)&&allowed()&&current()&&typeof evidence(p,this.ports.monitor.snapshot(),this.profiles)==='object'){
      this.sessions.activate(row,cmd.options)
      if(cmd.options.monitor&&this.ports.rig)this.refreshRig(row)
     }
    }
    this.ports.publish(this.snapshot())
    return this.snapshot()
   }finally{this.dispatching=false}
  }
  if(cmd.action==='cancel'){
   if(this.pending?.profile===p.id&&this.pending.state==='Validating')this.mark(this.pending,'Cancelled')
   return this.snapshot()
  }
  if(!this.ports.visible()||this.dispatching||this.pending||now-this.last<3000)throw Error('Launch busy')
  this.last=now
  if(cmd.action==='client'){
   if(adapter(p)!=='steam')throw Error('Steam profile required')
   this.dispatching=true
   try{await this.ports.openSteam()}finally{this.dispatching=false}
   return this.snapshot()
  }
  if(this.observed.has(p.id)||[...this.observed.values()].some(row=>row.game===canonical(p)))return this.snapshot()
  const a=this.create(p,now)
  this.pending=a
  this.mark(a,'Validating')
  if(a.session&&cmd.named)a.session.named=cmd.named
  this.dispatching=true
  const valid=()=>this.pending===a&&!this.stopped&&this.profiles.some(x=>JSON.stringify(x)===JSON.stringify(p))
  try{
   if(adapter(p)==='unavailable')throw new LaunchError('Unsupported launcher. Check the official client or rediscover your installation.')
   this.watch(90000)
   const plan=await this.ports.validate(p)
   if(!valid())return this.snapshot()
   const options=cmd.options??plain
   if(a.session&&!directSteamPlay(p,options,plan.uri)){a.session.stage='Awaiting confirmation';this.ports.publish(this.snapshot())}
   if(!await this.ports.confirm(p,plan,options)){
    if(valid())this.mark(a,'Cancelled')
   }else if(valid()){
    let automate=allowed()
    if(automate&&this.ports.approve){
     try{automate=await this.ports.approve(p,plan,options,cmd.named)}
     catch{automate=false;a.session?.issues.push('Approval unavailable. Continuing without automation.')}
    }
    if(!valid())return this.snapshot()
    const final=await this.ports.validate(p)
    if(JSON.stringify(plan)!==JSON.stringify(final))throw new LaunchError('Executable changed. Review the new file before retrying.')
    if(!valid())return this.snapshot()
    if(!this.ports.visible()||this.ports.now()-now>=90000)throw new LaunchError('Return to the Library and try again.')
    for(let i=0;i<25&&valid();i++){
     const current=this.ports.monitor.snapshot()
     if(current.fullIdentity&&!current.stale&&current.sampledAt&&current.sampledAt>=now)break
     await new Promise(resolve=>setTimeout(resolve,120))
    }
    if(!valid())return this.snapshot()
    const sample=this.ports.monitor.snapshot()
    if(!sample.sampledAt||sample.sampledAt<now||!this.ports.visible()){
     this.mark(a,'Status unknown','No fresh process snapshot. Return to Library and retry.')
     return this.snapshot()
    }
    for(const other of this.profiles){
     if(other.id!==p.id&&canonical(other)!==canonical(p)&&!same(other.name,p.name))continue
     const status=evidence(other,sample,this.profiles)
     if(typeof status==='object'){
      this.detect(other,status.start)
      if(valid())this.mark(a,'Unavailable','Another installation is already running.')
      return this.snapshot()
     }
     if(status==='unknown'&&other.id===p.id){
      this.mark(a,'Status unknown','No reliable process check. Refresh and verify your executable in My Rig.')
      return this.snapshot()
     }
    }
    if(automate&&allowed()){this.sessions?.authorize(a,options);this.revisions.set(a,revision)}
    else if(options.monitor||options.quiet||options.mode!=='Unchanged'||options.capture!=='Off')a.session?.issues.push('Profile actions skipped')
    this.mark(a,'Launch requested')
    if(plan.uri)this.mark(a,'Launcher starting')
    await this.ports.invoke(final)
    if(valid())this.mark(a,'Awaiting game','Check the launcher for updates or sign-in.')
   }
  }catch(error){
   if(valid()){
    const code=(error as NodeJS.ErrnoException)?.code
    this.mark(a,error instanceof LaunchError||code==='ENOENT'?'Unavailable':'Failed',error instanceof LaunchError?error.message:
     code==='ENOENT'?'File missing. Rediscover the installation.':code==='EACCES'||code==='EPERM'?'Access denied. Review executable permissions.':'Could not start the application. Check the installation and launcher.')
   }
  }finally{
   this.dispatching=false
   if(this.pending===a&&!valid())this.mark(a,'Cancelled','Registration changed.')
   if(!this.tracking&&!this.observed.size&&!this.pending)this.release()
  }
  return this.snapshot()
 }
 suspend(){
  if(this.pending)this.mark(this.pending,'Status unknown','APX stopped observing this request.')
  for(const a of this.observed.values())this.mark(a,'Status unknown','APX stopped observing this game.')
  this.observed.clear();this.missing.clear();this.release()
 }
 drain(){return this.sessions?.drain()}
 dispose(){
  this.stopped=true;this.unsubscribe()
  this.suspend()
 }
}
