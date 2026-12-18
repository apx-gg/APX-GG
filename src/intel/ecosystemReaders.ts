import {readPrefs,key as libraryKey} from '../library/registry.ts'
import {supabase} from '../lib/supabase.ts'
import {safeLink,type Game} from './feed.ts'
import {effective,type Settings,type Defaults} from './personal.ts'
import {label,registry,teamEvidence,selected,localRows,type Selection,type Evidence,type Module,type Reader} from './ecosystem.ts'

export type Catalog={uid:string;games:Game[];following:string[];settings?:Settings;defaults?:Defaults}
export function readers(c:Catalog,q:Selection):Partial<Record<Module,Reader>>{
 const db=supabase!
 const game=c.games.find(g=>g.id===q.game)
 const checked=async()=>{
  const {data}=await db.auth.getSession()
  if(!c.uid||data.session?.user.id!==c.uid)throw Error('Account changed')
 }
 return {
 'My Rig':async()=>localRows(selected(c.uid),'My Rig',q),
 Studio:async()=>localRows(selected(c.uid),'Studio',q),
 'Game Library':async()=>{
  const p=game&&c.settings&&c.defaults?effective(c.settings,c.defaults,game.id):undefined
  if(!game)return []
  const entry=readPrefs(localStorage.getItem(libraryKey(c.uid))).items[game.id]
  return [{module:'Game Library',kind:'Intel catalog',at:Date.now(),text:game.title+(entry&&!entry.hidden?(entry.favorite?' · Library favorite':' · Saved to library'):'')+' · '+(c.following.includes(game.id)?'Followed':'Not followed')+
   (p?' · '+[...p.styles,...p.platforms,...p.roles,...p.favorites].slice(0,12).map(label).join(' · '):''),limit:registry['Game Library'].limit+' · cached preferences at review time.'}]
 },
 Teams:async signal=>{
  if(!q.team.trim())return []
  await checked()
  const {data}=await db.from('apx_team_members').select('team_id,user_id,role,apx_teams!inner(name)').eq('user_id',c.uid).eq('apx_teams.name',q.team.trim()).limit(2).abortSignal(signal).throwOnError()
  if(data.length!==1||data[0].user_id!==c.uid)return []
  const member=data[0],team=member.team_id
  const {data:events}=await db.from('apx_team_scrims').select('team_id,starts_at,status').eq('team_id',team).gt('starts_at',new Date().toISOString()).in('status',['scheduled','confirmed']).order('starts_at').limit(5).abortSignal(signal).throwOnError()
  await checked()
  return teamEvidence(c.uid,team,{...member,name:q.team.trim()},events)
 },
 Progression:async signal=>{
  await checked()
  const {data:s}=await db.rpc('apx_my_economy_snapshot').abortSignal(signal).throwOnError()
  if(!s||s.user_id!==c.uid)return []
  const rows:Evidence[]=[{module:'Progression',kind:'Account snapshot',at:Date.now(),text:[['Points',s.points_balance],['Level',s.level],['XP',s.total_xp]].map(([k,v])=>k+' '+label(typeof v==='number'?v:null)).join(' · '),limit:'Current account values, no prediction.'}]
  const awards=await db.from('apx_user_achievements').select('unlocked_at,apx_achievements(name)').eq('user_id',c.uid).not('unlocked_at','is',null).order('unlocked_at',{ascending:false}).limit(6).abortSignal(signal)
  for(const a of awards.data??[]){
   const award=Array.isArray(a.apx_achievements)?a.apx_achievements[0]:a.apx_achievements
   if(award?.name)rows.push({module:'Progression',kind:'Earned achievement',at:Date.parse(a.unlocked_at),text:label(award.name),limit:'Recent awards only.'})
  }
  await checked()
  return rows
 },
 Intel:async signal=>{
  if(!game)return []
  await checked()
  const {data}=await db.rpc('intel_brief',{g:game.id}).abortSignal(signal).throwOnError()
  return data.filter((a:{url:string})=>safeLink(a.url)).map((a:{title:string;url:string;authority:string;version:string;platforms:string[];issues:{quote:string;claim:number;revision:number}[];published:string;retrieved:string})=>({
   module:'Intel',kind:'Official publication · '+a.authority,at:Date.parse(a.published),text:game.title+' · '+a.title+' · version '+(a.version??'unknown')+' · '+(a.platforms?.join(', ')||'platform unavailable')+a.issues.map(i=>'\nKnown issue as published · revision '+i.revision+' · claim '+(i.claim+1)+' · '+i.quote).join(''),
   url:a.url,limit:'Retrieved '+a.retrieved+'. No session applicability assumed.'}))
 }
 }
}
