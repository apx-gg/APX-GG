import {installationIdentity} from '../rig/installedGames.ts'
import type {RigGameProfile} from '../rig/gameProfiles.ts'
import type {InstalledRigGame} from '../rig/installedGames.ts'
import type {StudioRecordingFile} from '../studio/types.ts'
export type Title={id:string;name:string;shortName?:string;coverImage?:string;genre?:string}
const extra:Title[]=[{id:'marvel_rivals',name:'Marvel Rivals'},{id:'battlefield',name:'Battlefield'},{id:'minecraft',name:'Minecraft'}]
const steam:Record<string,string>={siege:'359550',cs2:'730',call_of_duty:'1938090',apex:'1172470',overwatch2:'2357570',marvel_rivals:'2767030',dota2:'570',pubg:'578080'}
const details:Record<string,string[]>={
 siege:['Ubisoft','Ubisoft Montreal','Rainbow Six Siege','R6 Siege',"Tom Clancy's Rainbow Six Siege","Tom Clancy's Rainbow Six Siege X"],
 cs2:['Valve','Valve','CS2'],dota2:['Valve','Valve','Dota 2'],valorant:['Riot Games','Riot Games'],league_of_legends:['Riot Games','Riot Games','LoL'],
 apex:['Electronic Arts','Respawn Entertainment'],fortnite:['Epic Games','Epic Games'],rocket_league:['Psyonix','Psyonix'],pubg:['KRAFTON','PUBG Studios','PUBG: Battlegrounds']
}
export const normalize=(s:string)=>s.replace(/[™®]/g,'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
export function registry(games:Title[]){
 return [...new Map([...games,...extra].map(g=>[g.id,g])).values()].map(g=>{
  const [publisher,developer,...aliases]=details[g.id]??[]
  return {...g,publisher,developer,platforms:['Windows'],aliases:[g.name,g.shortName??'',...aliases].filter(Boolean),steam:steam[g.id],intel:!!steam[g.id]||['valorant','fortnite','league_of_legends','rocket_league','battlefield','minecraft'].includes(g.id)}
 })
}
export type Catalog=ReturnType<typeof registry>
export function identify(c:Catalog,name:string,links:{launcher:string;id:string}[]=[]){
 const ids=new Set(links.filter(x=>x.launcher==='steam').map(x=>x.id))
 const byId=c.filter(g=>g.steam&&ids.has(g.steam))
 if(ids.size)return ids.size===1?byId[0]?.id:undefined
 const exact=c.filter(g=>g.aliases.some(a=>normalize(a)===normalize(name)))
 return exact.length===1?exact[0].id:undefined
}
export const validExe=(s:string)=>/^[a-z]:\\(?:[^\\/:*?"<>|\x00-\x1f]+\\)*[a-z0-9][a-z0-9._-]{0,119}\.exe$/i.test(s)&&!s.split('\\').some(x=>/[. ]$/.test(x))
export const label=(s:unknown)=>typeof s==='string'&&s.trim().length>0&&s.length<=80&&!/[<>\\/\p{Cc}\p{Cf}]/u.test(s)
export function candidate(file:{name:string;path:string}):InstalledRigGame{
 if(!validExe(file.path)||!file.path.toLowerCase().endsWith('\\'+file.name.toLowerCase()+'.exe'))throw Error('Choose a supported Windows game executable.')
 return {id:'manual',installationId:crypto.randomUUID(),name:file.name,installPath:file.path.slice(0,file.path.lastIndexOf('\\')),installVerified:false,launcher:'manual',launchers:[],source:'manual',requiresConfirmation:true,confidence:'low',executableCandidates:[{...file,certainty:'user-review'}]}
}
export function installationState(p:RigGameProfile,d:Device,checked?:Record<string,boolean>){
 const exists=checked?.[p.id]
 return exists===true?'present':exists===false?'missing':d.verified[locationKey(p)]?'previous':'unknown'
}
export function register(row:InstalledRigGame,name:string,path:string,existing:RigGameProfile[]):RigGameProfile{
 if(!label(name)||!validExe(path)||!row.executableCandidates.some(e=>e.path===path)||existing.some(p=>[p.primaryExecutablePath,...p.associatedExecutablePaths??[]].some(x=>x?.toLowerCase()===path.toLowerCase())))throw Error('Check the title and executable. Already registered files cannot be added twice.')
 return {id:'game-'+crypto.randomUUID(),name:name.trim(),executableNames:[path.split('\\').at(-1)!.slice(0,-4)],primaryExecutablePath:path,installationDirectory:row.installPath,launcherAssociations:row.launchers.filter(a=>/^[a-z]{2,20}$/.test(a.launcher)&&(/^[a-z0-9_.:-]{1,200}$/i.test(a.id))&&(a.launcher!=='steam'||/^[1-9]\d{0,11}$/.test(a.id))),preset:'balanced',performanceGoal:'balanced',autoBoostApproved:false}
}
export type Entry={name:string;added:number;favorite?:boolean;hidden?:boolean;tags?:string[]}
export type Group={name:string;ids:string[]}
export const defaults={layout:'Grid',size:'Standard',density:'Roomy',sort:'Title',featured:'',info:true}
export type Preferences={items:Record<string,Entry>;groups:Group[];view:typeof defaults}
export type Device={bindings:Record<string,string>;media:Record<string,string>;verified:Record<string,number>;methods:Record<string,string>}
export type Sync={owner:string;preferences:Preferences}
export type FutureLaunch={kind:'launcher'|'windows-app'|'standalone';installationId:string;enabled:false}
export const key=(owner:string,device=false)=>'apx.library.v1.'+(device?'device.':'account.')+owner
const safe=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,100}$/i.test(v)&&!Object.hasOwn(Object.prototype,v)
export function readPrefs(raw:string|null):Preferences{
 const p=JSON.parse(raw??'{}')
 const items:Preferences['items']={}
 for(const [id,item] of Object.entries(p.items??{}).slice(0,2000)){
  const e=item as Entry
  if(safe(id)&&label(e?.name)&&Number.isFinite(e.added))items[id]={name:e.name,added:e.added,favorite:e.favorite===true,hidden:e.hidden===true,tags:Array.isArray(e.tags)?e.tags.filter(label).slice(0,12):[]}
 }
 const groups:Group[]=[]
 for(const g of Array.isArray(p.groups)?p.groups.slice(0,60):[])if(label(g?.name)&&Array.isArray(g.ids)&&!groups.some(a=>a.name===g.name))groups.push({name:g.name,ids:[...new Set<string>(g.ids.filter(safe))].slice(0,2000)})
 const v=p.view??{}
 return {items,groups,view:{layout:v.layout==='List'?'List':'Grid',size:['Compact','Expanded'].includes(v.size)?v.size:'Standard',density:v.density==='Dense'?'Dense':'Roomy',sort:['Recent','Added','Favorites'].includes(v.sort)?v.sort:'Title',featured:safe(v.featured)?v.featured:'',info:v.info!==false}}
}
export function readDevice(raw:string|null):Device{
 const d=JSON.parse(raw??'{}')
 const map=(o:unknown):Record<string,string>=>Object.fromEntries(Object.entries(o??{}).filter(([k,v])=>k.length<=300&&safe(v)).slice(0,5000).map(([k,v])=>[k,String(v)]))
 return {bindings:map(d.bindings),media:map(d.media),methods:map(d.methods),verified:Object.fromEntries(Object.entries(d.verified??{}).filter(([k,v])=>safe(k)&&Number.isFinite(v)&&Number(v)>0&&Number(v)<=Date.now()).map(([k,v])=>[k,Number(v)]))}
}
export function locationKey(p:RigGameProfile){
 return installationIdentity(p.id,p.primaryExecutablePath??p.installationDirectory??'')
}
export function library(c:Catalog,profiles:RigGameProfile[],p:Preferences,d:Device,selected:string[],history:{profileId:string;endedAt?:number|null}[]){
 const rows=new Map<string,{id:string;name:string;profiles:RigGameProfile[];played:number}>()
 function add(id:string,name:string){
  const row=rows.get(id)??{id,name:c.find(g=>g.id===id)?.name??name,profiles:[] as RigGameProfile[],played:0}
  rows.set(id,row);return row
 }
 for(const [id,e] of Object.entries(p.items))add(id,e.name)
 for(const g of c)if(selected.includes(g.id))add(g.id,g.name)
 for(const profile of profiles){
  const previous=[...rows.values()].find(r=>r.profiles.some(p=>normalize(p.name)===normalize(profile.name)&&!p.launcherAssociations?.length))
  const link=profile.launcherAssociations?.[0]
  const fallback=link?installationIdentity(link.launcher,link.id):previous?.id??profile.id
  const id=d.bindings[profile.id]??identify(c,profile.name,profile.launcherAssociations)??fallback
  const row=add(id,profile.name)
  row.profiles.push(profile)
  for(const s of history)if(s.profileId===profile.id&&s.endedAt&&s.endedAt<=Date.now())row.played=Math.max(row.played,s.endedAt)
 }
 return [...rows.values()]
}
export function mediaGame(file:StudioRecordingFile,d:Device){
 const ids=new Set(file.eventMarkers?.filter(e=>e.eventSource==='game-adapter'&&e.verification==='provider-verified'&&!!file.captureSessionId&&e.recordingSessionId===file.captureSessionId).map(e=>e.gameId))
 return d.media[file.id]??(ids.size===1?[...ids][0]:undefined)
}
