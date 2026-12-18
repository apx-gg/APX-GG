import {useEffect,useState,useSyncExternalStore} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import {intelligence} from '../intel/operations.ts'
import {safeLink} from '../intel/feed.ts'
import {mediaGame,type Device} from './registry.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {friendsFor,matches,receiptsFor,type Row} from './hub.ts'
import type {StudioRecordingFile} from '../studio/types.ts'
import type {PerformanceReceipt} from '../rig/performanceReceipt.ts'
import type {OptimizationMemoryRecord} from '../rig/optimizationMemory.ts'
import type {PlayerProfile} from '../services/social.ts'
type Article={title:string;url:string;authority:string;published:string;retrieved:string;version:string|null;platforms:string[];issues:{quote:string}[]}
type Social={friends:PlayerProfile[];teams:{id:string;name:string}[]|null;groups:{handle:string;name:string}[]|null;threads:{friend:string;id:string}[]|null}
type Data={Intel:Article[];Studio:StudioRecordingFile[];Social:Social;History:{items:PerformanceReceipt[];memory:OptimizationMemoryRecord[]|null}}
export type Source=keyof Data
export type Resources={[K in Source]?:Data[K]|'Loading'|'Unavailable'}
export function useHubData(uid:string,row:Row,device:Device,enabled:boolean,tab:string,source?:Source){
 const protectedWork=useSyncExternalStore(subscribeWorkspaceActivity,getWorkspaceActivity).length>0
 enabled=enabled&&!protectedWork
 const [data,set]=useState<Resources>({})
 const [retry,load]=useState<{s:Source;n:number;tab:string}>()
 const [visible,display]=useState(!document.hidden)
 useEffect(()=>{
  const change=()=>display(!document.hidden)
  document.addEventListener('visibilitychange',change)
  return ()=>document.removeEventListener('visibilitychange',change)
 },[])
 const id=row.id,ids=row.profiles.map(p=>p.id).join(',')
 const requested=source??(retry?.tab===tab?retry.s:undefined)

 useEffect(()=>{
  if(!visible||!enabled){set({});return}
  if(!requested)return
  const s=requested,controller=new AbortController(),signal=controller.signal
  set(old=>({...old,[s]:'Loading'}))
  async function read(){
   if(s==='Intel'){
    const {supabase}=await import('../lib/supabase.ts')
    signal.throwIfAborted()
    return intelligence.read(uid,'hub-brief/'+id,signal,async abort=>{
     if(!supabase)throw Error()
     const {data}=await supabase.rpc('intel_brief',{g:id}).abortSignal(abort).throwOnError()
     return (data as Article[]).filter(a=>safeLink(a.url)&&a.authority&&Date.parse(a.published)<=Date.now()&&Number.isFinite(Date.parse(a.retrieved))).slice(0,5)
    })
   }
   if(s==='Social'){
    const {loadSocialOverview}=await import('../services/social.ts')
    signal.throwIfAborted()
    const friends=friendsFor(await loadSocialOverview(uid),id)
    signal.throwIfAborted()
    const [teams,groups,threads]=await Promise.all([
     import('../services/teams.ts').then(async m=>(await m.loadTeams(uid)).filter(t=>t.membership.user_id===uid&&matches(row,t.primary_game)).map(({id,name})=>({id,name}))).catch(()=>null),
     import('../services/communities.ts').then(async m=>(await m.listCommunities({scope:'joined',limit:50})).filter(g=>matches(row,g.primary_game)).map(({handle,name})=>({handle,name}))).catch(()=>null),
     friends.length?import('../services/directMessages.ts').then(async m=>(await m.loadDirectConversations(uid)).filter(t=>!t.is_group&&friends.some(f=>f.id===t.player.id)).map(t=>({friend:t.player.id,id:t.id}))).catch(()=>null):[]
    ])
    return {friends,teams,groups,threads}
   }
   if(!desktopBridge.isAvailable)throw Error()
   const api=desktopBridge.studio
   if(s==='Studio')return (await api.getSnapshot()).recordings.filter(f=>f.status==='ready').sort((a,b)=>Date.parse(b.modifiedAt)-Date.parse(a.modifiedAt))
   const r=await api.receipts()
   signal.throwIfAborted()
   if(r.error)throw Error()
   const memory=await api.getRigOptimizationMemory().then(v=>v.records.filter(m=>row.profiles.some(p=>p.id===m.profileId))).catch(()=>null)
   return {items:receiptsFor(row,r.items),memory}
  }
  void read().then(result=>{if(!signal.aborted)set(old=>({...old,[s]:result}))}).catch(()=>{if(!signal.aborted)set(old=>({...old,[s]:'Unavailable'}))})
  return ()=>{
   controller.abort()
   set(old=>old[s]==='Loading'?{...old,[s]:undefined}:old)
  }
 },[uid,id,ids,enabled,visible,requested,retry?.s===requested?retry?.n:undefined])
 const files=Array.isArray(data.Studio)?data.Studio.filter(f=>mediaGame(f,device)===id):[]
 return {data,files,load:(s:Source)=>load({s,n:Date.now(),tab}),paused:!visible||!enabled}
}
