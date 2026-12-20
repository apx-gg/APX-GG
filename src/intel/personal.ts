import {competitive,casual,presetScore,presetOf} from './experience.ts'
import type {Article} from './feed.ts'
export const sections=['Daily briefing','Main game spotlight','Important updates','Followed games','Recommended intelligence','Recently published','Saved articles','Continue reading','Recent patch notes','Competitive announcements','Meta Watch highlights']
export const styles=['Competitive','Casual','Creating content']
export const modes=['Disabled','Major updates only','All followed game updates','Competitive announcements','Performance fixes','Server maintenance','Daily briefing only']
export const depths=['Quick','Standard','Detailed'] as const
export type Depth=typeof depths[number]
export const platforms=['PC','PlayStation','Xbox','Nintendo Switch','Mobile','Mac']
export const schemas:Record<string,{roles:string[],character:string}>={
 siege:{roles:['Attacker','Defender','Entry fragging','Support','Flex','Roaming','Anchoring'],character:'Operators'},
 cs2:{roles:['Entry','Support','Lurker','In-game leader','AWPer'],character:'Players or characters'},
 valorant:{roles:['Initiator','Duelist','Sentinel','Controller'],character:'Agents'},
 overwatch2:{roles:['Tank','Damage','Support'],character:'Heroes'},
 league_of_legends:{roles:['Top','Jungle','Mid','Bottom','Support'],character:'Champions'},
 dota2:{roles:['Carry','Mid','Offlane','Support'],character:'Heroes'}
}
export type GameChoice={styles?:string[];platforms?:string[];roles?:string[];favorites?:string[];equipment?:string[];topics?:string[];depth?:Depth;tier?:string}
export type Settings={quietStart?:number;quietEnd?:number;briefHour?:number;zone?:string;queue:boolean;metaAlerts:string[];inherit:boolean;learning:boolean;history:boolean;depth:Depth;styles?:string[];platforms?:string[];topics:string[];order:string[];hidden:string[];games:Record<string,GameChoice>;frequency:string;delivery:string;mode:string}
export type Defaults={styles:string[];platforms:string[]}
export type Signal={tags:string[];text:string;impact:string;relevance:string}
export type Item=Article&{replaces?:boolean;reviewed:string|null;signals:Signal[];feedback:string|null;opened:string|null;briefed:number|null;notified:number|null;saved_at:string|null;superseded_by?:string|null}
export type Effective=Required<GameChoice>
const clean=(v:unknown)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.trim()&&x.length<=64))].slice(0,40):[]
export const split=(v:string)=>clean(v.split(',').map(x=>x.trim()))
function pick(v:unknown,options:readonly string[],fallback:string){return typeof v==='string'&&options.includes(v)?v:fallback}
export function normalize(raw:unknown):Settings{
 const p=(raw&&typeof raw==='object'?raw:{}) as Partial<Settings>
 const games:Settings['games']=Object.create(null)
 for(const [id,g] of Object.entries(p.games??{}).slice(0,500)){
  if(!g||typeof g!=='object'||!/^[a-z0-9_-]+$/.test(id))continue
  const choice:GameChoice={tier:pick(g.tier,['Primary','Secondary','Regular'],'Regular')}
  for(const k of ['styles','platforms','roles','favorites','topics','equipment'] as const)if(Array.isArray(g[k]))choice[k]=clean(g[k])
  if(g.depth&&depths.includes(g.depth))choice.depth=g.depth
  games[id]=choice
 }
 const hour=(n?:number)=>Number.isInteger(n)&&n!>=0&&n!<24?n:0
 return {zone:typeof p.zone==='string'?p.zone.slice(0,64):'',quietStart:hour(p.quietStart),quietEnd:hour(p.quietEnd),briefHour:hour(p.briefHour),metaAlerts:clean(p.metaAlerts).filter(x=>['Trend','Emerging','Report','Correction','Balance'].includes(x)),queue:p.queue!==false,history:p.history!==false,inherit:p.inherit!==false,learning:p.learning!==false,depth:pick(p.depth,depths,'Standard') as Depth,
 styles:p.styles===undefined?undefined:clean(p.styles),platforms:p.platforms===undefined?undefined:clean(p.platforms),
 topics:clean(p.topics),games,order:[...new Set([...clean(p.order).filter(x=>sections.includes(x)),...sections])],hidden:clean(p.hidden),
 mode:pick(p.mode,modes,'Disabled'),frequency:pick(p.frequency,['Daily','Weekly','Major updates only','Manual','Off'],'Daily'),
 delivery:pick(p.delivery,['In Intel','In Intel with reminder'],'In Intel')}
}
export function effective(p:Settings,d:Defaults,id:string):Effective{
 const g=p.games[id]??{}
 return {styles:g.styles??p.styles??(p.inherit?d.styles:[]),platforms:g.platforms??p.platforms??(p.inherit?d.platforms:[]),
 roles:g.roles??[],favorites:g.favorites??[],equipment:g.equipment??[],topics:g.topics??p.topics,depth:g.depth??p.depth,tier:g.tier??'Regular'}
}
export function matchTerms(s:string,g:Effective){
 const text=' '+s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ')+' '
 return [...g.roles,...g.favorites,...g.equipment].filter(v=>{
  const token=v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
  return token&&text.includes(' '+token+' ')
 })
}
function platform(v:string){
 if(/^PS[45]|^PlayStation/i.test(v))return 'PlayStation'
 if(/^Xbox/i.test(v))return 'Xbox'
 if(/^Switch/i.test(v))return 'Nintendo Switch'
 return v.toLowerCase()==='pc'?'PC':v
}
export function applicable(a:Article,g:Effective){
 const p=a.scope.platforms??[]
 if(!p.length)return 'unknown'
 if(p.length===1&&/^all platforms$/i.test(p[0]))return 'match'
 if(p.length!==1||!g.platforms.length||!platforms.includes(platform(p[0])))return 'unknown'
 return g.platforms.includes(platform(p[0]))?'match':'other'
}
export function confirmed(a:Article,g:Effective){
 const s=a.scope as Article['scope']&{unsafe?:boolean;mixed?:boolean}
 return s.unsafe===false&&s.mixed===false&&s.status==='confirmed live'&&!!s.gameVersion&&applicable(a,g)==='match'
}
export function selectPersonal<T extends {id:number;text:string;tags:string[]}>(claims:T[],g:Effective){
 const relevant=[...(g.styles.includes('Competitive')?competitive:[]),...(g.styles.includes('Casual')?casual:[])]
 return claims.filter(c=>c.tags.some(t=>relevant.includes(t))||matchTerms(c.text,g).length||c.tags.some(t=>g.topics.includes(t)||t==='Fix'&&g.topics.includes('Hotfix')||t==='Competition'&&g.topics.includes('Competitive')))
}
const intersects=(a:string[],b:string[])=>a.some(k=>b.includes(k))
const priority=['Patch notes','Hotfix','Balance','Gameplay','Known issues','Known','Performance','Competitive','Events','Developer']
export function rank(pool:Item[],p:Settings,d:Defaults,following:string[],now:number,allowAll=false){
 const weights=new Map<string,number>()
 if(p.learning)for(const a of pool){
  if((a.scope as Article['scope']&{unsafe?:boolean}).unsafe!==false||(a.scope as Article['scope']&{mixed?:boolean}).mixed!==false||
   !following.includes(a.game_id)||a.superseded_by||!['verified','corrected','revised'].includes(a.state)||
   !['confirmed live','scheduled','announced'].includes(a.scope.status))continue
  const value=a.feedback==='More like this'?1:a.feedback==='Less like this'?-1:0
  for(const tag of a.categories){
   const key=a.game_id+':'+tag
   weights.set(key,(weights.get(key)??0)+value)
  }
 }
 return pool.flatMap(a=>{
  const g=effective(p,d,a.game_id),reasons:string[]=[]
  const scope=a.scope as Item['scope']&{unsafe?:boolean;mixed?:boolean}
  if(!['verified','corrected','revised'].includes(a.state)||a.superseded_by||scope.unsafe!==false||scope.mixed!==false||
    !['confirmed live','scheduled','announced','testing','proposed'].includes(scope.status)||(!allowAll&&!following.includes(a.game_id))||
    applicable(a,g)==='other'||a.feedback==='Hide this article'||a.feedback==='Not relevant')return []
  const live=!!a.reviewed&&confirmed(a,g)
  const event=!!a.reviewed&&['scheduled','announced'].includes(scope.status)&&intersects(a.categories,['Events','Competitive'])&&
    applicable(a,g)==='match'
  const tags=[...new Set([...a.categories,...(live?a.signals.flatMap(c=>c.tags):[])])]
  const major=live&&a.signals.some(c=>c.impact==='Major gameplay change'||c.relevance==='High')
  let score=0
  const add=(n:number,label:string)=>{score+=n;reasons.push(label)}
  if(following.includes(a.game_id))add(8,'Followed game')
  if(g.tier!=='Regular')add(g.tier==='Primary'?10:5,g.tier+' game')
  if(live)add(8,'Verified live update')
  if(event)add(5,'Reviewed announcement')
  if(major)add(10,'High relevance')
  if(intersects(g.topics,tags))add(7,'Preferred topic')
  const points=presetScore(g.styles,tags,a.title)
  if(points)add(points,'Relevant to your '+presetOf(g.styles).toLowerCase()+' preferences')
  if(g.styles.includes('Creating content')&&intersects(tags,['Events','Developer','Patch notes','Cosmetic']))add(7,'Creator interests')
  if(live){
   const terms=[...new Set(a.signals.flatMap(c=>matchTerms(c.text,g)))]
   if(terms.length)add(10,'Mentions '+terms.slice(0,3).join(', '))
   if(tags.includes('Performance'))add(4,'Performance relevance')
   if(applicable(a,g)==='match')add(3,'Platform match')
  }
  const age=(now-Date.parse(a.published??''))/86400000
  if(age>=0&&age<7)add(Math.ceil(7-age),'Published this week')
  const similar=a.categories.reduce((sum,k)=>sum+(weights.get(a.game_id+':'+k)??0),0)
  if(similar&&!a.feedback)add(Math.max(-6,Math.min(6,similar*3)),similar>0?'More like your preferred topics':'Reduced by similar feedback')
  if(p.learning&&a.feedback==='More like this')add(12,'Your positive feedback')
  if(p.learning&&a.feedback==='Less like this')add(-18,'Lowered by your feedback')
  return [{a,g,score,reasons,live,event,major,tags,important:major||intersects(tags,priority)}]
 }).sort((x,y)=>y.score-x.score||Date.parse(y.a.published??y.a.retrieved)-Date.parse(x.a.published??x.a.retrieved)||x.a.id.localeCompare(y.a.id))
}
export type Ranked=ReturnType<typeof rank>[number]
export function due(frequency:string,last:string|null,now:Date){
 if(frequency==='Off')return false
 if(!last||frequency==='Manual')return true
 const day=(d:Date)=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())
 return day(now)-day(new Date(last))>=(frequency==='Weekly'?7:1)*86400000
}
export function briefing(rows:Ranked[],last:string|null,now:Date,frequency='Daily'){
 const cutoff=last?Date.parse(last):now.getTime()-7*86400000
 return rows.filter(({a,live,event,important,major})=>frequency!=='Off'&&(frequency!=='Major updates only'||major)&&a.briefed!==a.revision&&!!a.reviewed&&Date.parse(a.reviewed)>cutoff&&Date.parse(a.reviewed)<=now.getTime()&&
  (event||live&&(important||a.scope.correction||a.revision>1)))
}
export type Quiet={enabled:boolean;game:boolean;optional:boolean;dnd:boolean}
export function eligible(rows:Ranked[],mode:string,q:Quiet){
 if(!q.enabled||q.game||!q.optional||q.dnd||!modes.includes(mode)||mode==='Disabled')return []
 return rows.filter(({a,live,major,tags})=>live&&a.notified!==a.revision&&(
  mode==='All followed game updates'||mode==='Daily briefing only'||mode==='Major updates only'&&major||
  mode==='Competitive announcements'&&intersects(tags,['Competitive','Competition'])||mode==='Performance fixes'&&tags.includes('Performance')&&intersects(tags,['Fix','Hotfix'])||
  mode==='Server maintenance'&&tags.includes('Maintenance')))
}

export function watchEpoch(subscribe:(fn:()=>void)=>()=>void,expire:()=>void,delay=250){
 let active=true,timer:ReturnType<typeof setTimeout>|undefined
 const off=subscribe(()=>{
  if(!active||timer!==undefined)return
  timer=setTimeout(()=>{timer=undefined;if(active)expire()},delay)
 })
 return ()=>{active=false;clearTimeout(timer);off()}
}
