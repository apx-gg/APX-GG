import {key,locationKey,normalize,type library} from './registry.ts'
import type {Activity} from './launch.ts'
import type {PerformanceReceipt} from '../rig/performanceReceipt.ts'
import type {SocialOverview} from '../services/social.ts'
export type Row=ReturnType<typeof library>[number]
export const tabs=['Overview','Performance','Intel','Studio','Social','Improvement','Sessions','Settings'] as const
export type Tab=typeof tabs[number]
export const widgets=['Quick actions','Readiness','Target','Briefing','Friends','Recordings','Clips','Sessions','Objectives'] as const
export type Widget=typeof widgets[number]
export const presets=['Competitive','Casual','Hybrid','Customize'] as const
export const sizes=['Compact','Standard','Expanded'] as const
export type Layout={preset:typeof presets[number];home:Tab;cards:Widget[];hidden:Widget[];sizes:Partial<Record<Widget,typeof sizes[number]>>;dense:boolean;actions:Tab[]}
const validId=(s:string)=>/^[a-z0-9][a-z0-9_-]{0,100}$/i.test(s)
export function hubUrl(game:string,tab?:Tab){
 if(!validId(game)||tab&&!tabs.includes(tab))return '/library'
 return '/library?game='+game+(tab?'&hub='+tab:'')
}
export function returnHub(s:unknown){
 if(typeof s!=='string')return ''
 const url=new URLSearchParams(s.split('?')[1]??'')
 const expected=hubUrl(url.get('game')??'',url.get('hub') as Tab)
 return expected===s&&s!=='/library'?s:''
}
export function preset(name:Layout['preset']='Hybrid'):Layout{
 const first:Widget[]=name==='Competitive'?['Readiness','Target','Briefing','Objectives','Sessions']:name==='Casual'?['Quick actions','Friends','Clips','Briefing']:['Quick actions','Readiness','Briefing','Friends']
 return {preset:name,home:'Overview',cards:[...new Set([...first,...widgets])],hidden:[],sizes:{[first[0]]:'Expanded'},dense:name==='Competitive',actions:name==='Competitive'?['Performance','Intel','Sessions','Social']:name==='Casual'?['Social','Studio','Intel']:['Performance','Studio','Social','Intel']}
}
export function loadLayout(raw:string|null):Layout{
 try{
  const o=JSON.parse(raw??'null')
  if(!o||!presets.includes(o.preset))return preset()
  const v=preset(o.preset)
  const subset=<T>(a:unknown,choices:readonly T[],fallback:T[])=>Array.isArray(a)?[...new Set<T>(a.filter(x=>choices.includes(x)))]:fallback
  return {...v,home:tabs.includes(o.home)?o.home:v.home,dense:o.dense===true,cards:[...new Set([...subset(o.cards,widgets,[]),...v.cards])],hidden:subset(o.hidden,widgets,[]),actions:subset(o.actions,tabs,v.actions),
   sizes:Object.fromEntries(widgets.filter(k=>sizes.includes(o.sizes?.[k])).map(k=>[k,o.sizes[k]]))}
 }catch{return preset()}
}
export const scope=(uid:string,id:string)=>key(uid)+'.hub.'+id
export const receiptsFor=(row:Row,items:PerformanceReceipt[])=>items.filter(v=>row.profiles.some(p=>p.id===v.profile)).sort((a,b)=>b.start-a.start)
export const eventsFor=(row:Row,history:Activity[])=>history.filter(e=>row.profiles.some(p=>p.id===e.profile&&locationKey(p)===e.installation))
export const friendsFor=(s:SocialOverview,id:string)=>s.friends.filter(f=>!s.blocked.some(b=>b.id===f.id)&&f.games.some(g=>g.game_id===id))
export const matches=(row:Row,title:string)=>title===row.id||normalize(title)===normalize(row.name)
export const canRead=(tab:Tab,optional:boolean,visible:boolean)=>optional&&visible&&['Intel','Studio','Performance','Sessions','Social'].includes(tab)
export const analysisStatus='Gameplay Analysis is unavailable. No sample records are used.'
export function sessionReceipt(items:PerformanceReceipt[],id:string,profile:string){
 return items.find(r=>r.profile===profile&&r.source==='Gameplay'&&r.id==='game/'+id)
}
