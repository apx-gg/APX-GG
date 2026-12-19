import {parseActions,type Actions} from './profiles.ts'
import type {Session} from './session.ts'
import type {RigGameProfile} from '../rig/gameProfiles.ts'
import {locationKey} from './registry.ts'
export type Phase='Ready'|'Unavailable'|'Validating'|'Launch requested'|'Launcher starting'|'Awaiting game'|'Running'|'Already running'|'Exited'|'Failed'|'Timed out'|'Cancelled'|'Status unknown'
export type Activity={session?:Session;profile:string;installation:string;game:string;state:Phase;reason:string;requested:number|null;started:number|null;exited:number|null;observed:number}
export type LaunchRequest={action:'play'|'cancel'|'client'|'release'|'activate'|'primary';named?:string;sessionId?:string;options?:Actions;profile:string;installation:string}|{action:'status'}|{action:'observe'}|{action:'permissions'}
export const active=(s:Phase)=>['Validating','Launch requested','Launcher starting','Awaiting game'].includes(s)
export const running=(s:Phase)=>s==='Running'||s==='Already running'
export function request(input:unknown):LaunchRequest{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid request')
 const {action,profile,installation}=input as Record<string,unknown>
 if((action==='status'||action==='observe'||action==='permissions')&&Object.keys(input).length===1)return {action}
 if(typeof profile!=='string'||!/^[a-z0-9][a-z0-9-]{2,99}$/.test(profile)||
 typeof installation!=='string'||!/^install-[a-f0-9]{8}-[a-f0-9]{8}$/.test(installation))throw Error('Invalid request')
 const {sessionId,options}=input as Record<string,unknown>
 const length=Object.keys(input).length
 if(action==='activate'||action==='release'||action==='primary'){
  if(typeof sessionId!=='string'||!/^[a-f0-9-]{36}$/.test(sessionId)||length!==(action==='activate'?5:4))throw Error('Invalid session')
  return {action,profile,installation,sessionId,...action==='activate'&&{options:parseActions(options)}}
 }
 if(action==='play'&&length===5&&Object.hasOwn(input,'options')){
  const {named}=input as Record<string,unknown>
  if(typeof named!=='string'||!Object.hasOwn(input,'named')||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(named))throw Error('Invalid profile')
  return {action,profile,installation,options:parseActions(options),named}
 }
 if(action==='play'&&length===4&&Object.hasOwn(input,'options'))return {action,profile,installation,options:parseActions(options)}
 if(length===3&&(action==='play'||action==='client'||action==='cancel'))return {action,profile,installation}
 throw Error('Invalid request')
}
export function adapter(p:RigGameProfile){
 const ids=p.launcherAssociations??[]
 if(!p.primaryExecutablePath||!p.installationDirectory)return 'unavailable'
 if(!ids.length)return 'standalone'
 return ids.length===1&&ids[0].launcher==='steam'&&steamUri(ids[0].id)?'steam':'unavailable'
}
// Only an exact, validated Steam target with no side effects is a one-click launch.
export function directSteamPlay(p:RigGameProfile,actions:Actions,uri?:string|null){
 return adapter(p)==='steam'&&uri===steamUri(p.launcherAssociations![0].id)
  &&actions.capture==='Off'&&!actions.monitor&&actions.quiet===false&&actions.mode==='Unchanged'
}
export function steamUri(id:string){
 return typeof id==='string'&&/^[1-9]\d{0,9}$/.test(id)&&Number(id)<4294967295?'steam://run/'+id:null
}
export function preferred(profiles:RigGameProfile[],id?:string){
 return id?profiles.find(p=>locationKey(p)===id):profiles.length===1?profiles[0]:undefined
}
export function activityFor(events:Activity[],p:RigGameProfile){
 return events.find(e=>e.profile===p.id&&e.installation===locationKey(p))
}
