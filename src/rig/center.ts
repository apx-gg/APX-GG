import type {RigResourceSample} from './telemetry.ts'
import type {RigProcessInfo} from './processes.ts'
import type {RigGameProfile} from './gameProfiles.ts'
import type {Target} from './targets.ts'
import type {GuardReport} from './frameGuard.ts'

export const knobs={
 min:{label:'Minimum processor state',guid:'893dee8e-2bef-41e0-89c6-b55d0929964c'},
 max:{label:'Maximum processor state',guid:'bc5038f7-23e0-4960-96da-33abaf5935ec'},
 boost:{label:'Processor boost policy',guid:'be337238-0d82-4146-a960-4f3749d470c7'},
 epp:{label:'Energy performance preference',guid:'36687f9e-e3a5-4dbf-b1dc-15eb381c6863'}
}
export type Knob=keyof typeof knobs
export type Source='ac'|'battery'
export type Values=Partial<Record<Knob,number>>
export type Policy={guid:string;ac:Values;battery:Values;digest:string}
export type Change={setting:Knob;source:Source;value:number}
export type Trial=Change&{guid:string;original:string;before:number;name:string;baseDigest:string;digest:string}
export type Display={device:string;width:number;height:number;hz:number;rates:number[];hdr:boolean|null;signature:string}
export type Volume={letter:string;free:number;size:number;media?:string;health?:string;busy?:number}
export type NativeInfo={policies:Policy[];screens:Display[];graphics:{name:string;kind:string}[];volumes:Volume[];vendor:string;architecture:string}
export type Rule={profile:string;name:string;path:string;exception:boolean}
export type CenterEntry={at:number;action:string;before:string;requested:string;result:string;profile?:string;applied?:string;recovery?:boolean;end?:number}
export type CenterState={trials:Trial[];rules:Rule[];entries:CenterEntry[]}
export type CenterCommand={kind:'inspect'}|({kind:'prepare';original:string}&Change)|{kind:'remove';guid:string}|
  {kind:'refresh';screen:Display;hz:number}|{kind:'rule';profile:string;pid:number;exception:boolean}|
  {kind:'forget';profile:string;path:string}|{kind:'close';profile:string;pid:number;startedAt:string}
export function checkPolicy(hw:Pick<NativeInfo,'vendor'|'architecture'>,p:Policy|undefined,c:Change){
 if(!p||!['AMD','Intel'].includes(hw.vendor)||hw.architecture!=='x64')throw Error('Requires a readable x64 AMD or Intel processor policy.')
 if(!Object.hasOwn(knobs,c.setting)||!['ac','battery'].includes(c.source)||!Number.isInteger(c.value)||c.value<0||c.value>(c.setting==='boost'?2:100))throw Error('Unsupported processor request.')
 const values=p[c.source],before=values[c.setting]
 if(before==null||!Number.isInteger(before)||before<0||before>(c.setting==='boost'?2:100)||before===c.value||
   values.min==null||values.max==null||values.min<0||values.max>100||values.min>values.max||
   c.setting==='min'&&c.value>values.max||c.setting==='max'&&c.value<values.min)throw Error('Unavailable, unchanged or inconsistent processor policy.')
 return before
}
export function trialMatches(t:Trial,base?:Policy,copy?:Policy){
 return !!base&&!!copy&&base.guid===t.original&&copy.guid===t.guid&&base.digest===t.baseDigest&&copy.digest===t.digest&&
   base[t.source][t.setting]===t.before&&copy[t.source][t.setting]===t.value
}
export function validateDisplay(screens:Display[],expected:Display,hz:number,busy:boolean){
 const d=screens[0]
 if(busy||screens.length!==1||!d||d.device!==expected.device||d.signature!==expected.signature||d.hz!==expected.hz||
    !Number.isInteger(hz)||hz===d.hz||hz<24||!d.rates.includes(hz)||!d.rates.includes(d.hz))throw Error('A single unchanged idle display and matching enumerated modes are required.')
 return d
}
export function eligibleApp(p:RigProcessInfo,profiles:RigGameProfile[]){
 // Only known, non-editor GUI clients. No executable supplied by the renderer.
 const path=p.executablePath?.replaceAll('/','\\').toLowerCase()
 const name=p.name.toLowerCase().replace(/\.exe$/,'')
 return !!path&&!!p.startedAt&&!p.inaccessible&&p.category==='user'&&
  ['spotify','vlc','musicbee','foobar2000'].includes(name)&&path.endsWith('\\'+name+'.exe')&&
  !profiles.some(g=>g.executableNames.some(e=>e.toLowerCase().replace(/\.exe$/,'')===name))
}
export function approved(p:RigProcessInfo,profiles:RigGameProfile[],rules:Rule[],profile:string){
 const matches=rules.filter(r=>r.path.toLowerCase()===p.executablePath?.toLowerCase())
 return eligibleApp(p,profiles)&&!matches.some(r=>r.exception)&&matches.some(r=>r.profile===profile)
}
export function gameVolume(profile:RigGameProfile,volumes:Volume[]){
 const letter=(profile.installationDirectory||profile.primaryExecutablePath)?.match(/^([a-z]):[\\/]/i)?.[1]
 return letter?volumes.find(v=>v.letter.toLowerCase()===letter.toLowerCase()):undefined
}
export function insights(samples:RigResourceSample[],target:Target,guard?:GuardReport,now=Date.now()){
 const recent=samples.filter(s=>s.at<=now&&now-s.at<=30000)
 const sustained=(test:(s:RigResourceSample)=>boolean)=>new Set(recent.filter(test).map(s=>Math.floor((s.windowsAt??s.at)/1000))).size>=20
 const ram=sustained(s=>!!s.memoryTotalBytes&&(s.memoryUsedBytes??0)>=s.memoryTotalBytes*.9)
 const commit=sustained(s=>(s.commitPercent??0)>=90)
 const disk=sustained(s=>(s.diskActivePercent??0)>=95)
 const gpu=sustained(s=>(s.gpuPercent??0)>=95&&(s.gpuAt==null||Math.abs(s.at-s.gpuAt)<1500))
 const vram=sustained(s=>!!s.vramTotalBytes&&(s.vramUsedBytes??0)>=s.vramTotalBytes*.95)
 const related=guard?.events.filter(e=>(e.sample?.diskActivePercent??0)>=95).length
 const advice:string[]=[]
 if(vram)advice.push('VRAM stayed near capacity. Test one lower texture tier. Fine surfaces may look softer.')
 if(gpu)advice.push('Sustained GPU load suggests testing a lower render scale at the same output resolution. Expect less detail.')
 if(ram||commit)advice.push('Review large background applications. High commit usage alone does not prove paging stalls.')
 if(disk||related)advice.push('Repeat the same route and compare storage activity around spikes before considering another drive.')
 if(guard?.degraded)advice.push('Frame Guard detected sustained degradation. Check clocks and thermals before raising a power budget.')
 if(typeof target==='number')advice.push('Compare an in-game cap of '+target+' FPS with your current setting if supported. A cap trades peak throughput for a steadier workload.')
 else if(target==='consistency'||target==='efficiency')advice.push('Test a sustainable in-game cap below measured peaks. Compare frame-time spread and available watts.')
 return {ram,commit,disk,gpu,vram,related,advice}
}
