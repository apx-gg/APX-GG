export const profiles=['Full Experience','Balanced','Gaming Priority','Low Resource','Battery Saver'] as const
export type Profile=typeof profiles[number]
export type Stage='Uninitialized'|'Loading'|'Active'|'Background'|'Suspended'|'Dormant'|'Protected'|'Error'
export const defaults={automatic:true,preferred:'Balanced' as Profile,gaming:true,background:true,refresh:true,animations:true,acceleration:true,deferExports:false,interval:2}
export type Preferences=typeof defaults
export function preferences(raw:unknown):Preferences{
 const p={...defaults}
 if(raw&&typeof raw==='object'){
  for(const key of ['automatic','acceleration','gaming','background','refresh','animations','deferExports'] as const){
   const v=(raw as Preferences)[key]
   if(typeof v==='boolean')p[key]=v
  }
  const {preferred,interval}=raw as Preferences
  if(profiles.includes(preferred))p.preferred=preferred
  if([1,2,5].includes(interval))p.interval=interval
 }
 return p
}
export const modules=['Core','Authentication','Notifications','Presence','Social','Messages','Teams','Communities','Intel','Rig','Studio','Editor','Voice','Replay','Overlay','Game discovery','Recovery','Optimization','Settings','Telemetry'] as const
export type Module=typeof modules[number]
export type Locks=Partial<Record<Module,string[]>>
export type Inputs={visible:boolean;focused:boolean;minimized:boolean;game:boolean;battery:boolean;cpu?:number|null;gpu?:number|null;ram:number;route:Module;locks:Locks;observing?:boolean;discovering?:boolean}
export type Transition={at:number;name:string;state:string}
export type Policy={profile:Profile;animations:boolean;optional:boolean;deferExports:boolean;game:boolean;interval:number}
export type Report={policy:Policy;events:Transition[];protected:string[];deferred:string[]}
export type Monitor={prefs:Preferences;report:Report;states:Record<Module,Stage>;processes:{pid:number;type:string}[];samples:import('./telemetry.ts').RigResourceSample[]}
export class LeasePool{
 private owners=new Set<string>()
 private start:()=>void
 private stop:()=>void
 constructor(start:()=>void,stop:()=>void){this.start=start;this.stop=stop}
 set(owner:string,on:boolean){
  if(on&&!this.owners.has(owner)){
   if(!this.owners.size)this.start()
   this.owners.add(owner)
  }else if(!on&&this.owners.delete(owner)&&!this.owners.size)this.stop()
 }
 has(owner:string){return this.owners.has(owner)}
 get count(){return this.owners.size}
 clear(){for(const k of this.owners)this.set(k,false)}
}
export class Coordinator{
 sessionMode?:Profile
 prefs=preferences(null)
 states=Object.fromEntries(modules.map(m=>[m,'Uninitialized'])) as Record<Module,Stage>
 events:Transition[]=[]
 profile:Profile='Balanced'
 private pending?:Profile
 private since=0
 private last=-Infinity
 private pressured=false
 private log(name:string,state:string,at:number){
  this.events=[...this.events.slice(-63),{at,name,state}]
 }
 stage(m:Module,next:Stage,at=Date.now()){
  if(this.states[m]!==next){
   this.states[m]=next;this.log(m,next,at)
  }
 }
 evaluate(i:Inputs,now=Date.now(),override=false):Report{
  const p=this.prefs,hidden=i.minimized||!i.visible
  const high=(i.cpu??0)>=85||i.ram>=90||(i.gpu??0)>=95
  if(high)this.pressured=true
  else if((i.cpu??0)<70&&i.ram<80&&(i.gpu??0)<80)this.pressured=false
  const target=this.sessionMode??(!p.automatic?p.preferred:i.game&&p.gaming?'Gaming Priority':i.battery?'Battery Saver':
   hidden||this.pressured?'Low Resource':!i.focused?'Balanced':p.preferred)
  if(target!==this.pending){this.pending=target;this.since=now}
  if(target!==this.profile&&(override||!p.automatic||now-this.since>=5000&&now-this.last>=15000)){
   this.profile=target;this.last=now;this.log('Profile',target,now)
  }
  const reduced=!['Full Experience','Balanced'].includes(this.profile)
  const policy={profile:this.profile,game:i.game,optional:p.refresh&&!hidden&&!reduced&&(p.background||i.focused),
    animations:p.animations&&!hidden&&!reduced&&i.focused,deferExports:p.deferExports&&i.game,interval:p.interval}
  const locked:string[]=[]
  for(const name of modules){
   const owners=i.locks[name]
   if(owners?.length){
    locked.push(...owners.map(v=>name+' · '+v))
    this.stage(name,'Protected',now)
   }else if(name==='Telemetry'&&i.observing)this.stage(name,'Active',now)
   else if(name==='Game discovery'&&i.discovering)this.stage(name,i.game||hidden?'Suspended':'Active',now)
   else if(name===i.route)this.stage(name,hidden?'Suspended':i.focused?'Active':'Background',now)
   else if(name==='Core'||name==='Presence'||name==='Overlay')this.stage(name,'Background',now)
   else if(name==='Game discovery'&&(hidden||i.game))this.stage(name,'Suspended',now)
   else if(this.states[name]!=='Uninitialized'&&this.states[name]!=='Error')this.stage(name,'Dormant',now)
  }
  const deferred=[...(!policy.optional?['Optional refresh','Editor thumbnails and waveforms']:[]),
   ...(!policy.animations?['Decorative motion']:[]),...(hidden||i.game?['Deep discovery']:[]),...(policy.deferExports?['New editor exports']:[])]
  return {policy,events:this.events.slice(),protected:locked,deferred}
 }
}

