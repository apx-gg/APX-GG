import {availability,type Source} from './feed.ts'
import type {Ranked,Settings} from './personal.ts'

export const presets=['Competitive','Casual','Hybrid','Customize'] as const
export type Preset=typeof presets[number]
export function presetOf(styles:string[]):Preset{
 const competitive=styles.includes('Competitive'),casual=styles.includes('Casual')
 return competitive&&casual?'Hybrid':competitive?'Competitive':casual?'Casual':'Customize'
}
export function identities(preset:Preset,creator:boolean){
 const styles:string[]=preset==='Hybrid'?['Competitive','Casual']:preset==='Customize'?[]:[preset]
 if(creator)styles.push('Creating content')
 return styles
}
export function onboardingStyles(interests:string[],experience:unknown){
 return presets.includes(experience as Preset)?identities(experience as Preset,interests.includes('Creating content')):interests
}
export const competitive=['Competitive','Competition','Ranked','Balance','Matchmaking','Equipment','Character','Agent','Operator','Ability','Accuracy','Health','Gameplay','Movement','Performance','Known','Known issues','Patch notes']
export const casual=['Game news','Events','Map','Accessibility','Cosmetic','Interface','Seasonal','New content','Game mode','Community','Gameplay']
export function presetScore(styles:string[],tags:string[],headline:string){
 const type=presetOf(styles)
 const direct=tags.some(t=>['Competitive','Competition','Ranked','Balance','Matchmaking'].includes(t))
 const play=tags.some(t=>competitive.includes(t))
 const general=tags.some(t=>casual.includes(t))||/\b(season|community|new mode|new content|cosmetics?|quality of life)\b/i.test(headline)
 if(type==='Hybrid')return play||general?7:0
 if(type==='Competitive')return direct?12:play?5:0
 return type==='Casual'&&general?7:0
}
export function coverage(followed:string[],sources:Source[],now:number){
 return followed.filter(id=>!sources.some(s=>s.game_id===id&&s.method==='steam'&&s.enabled&&s.verified&&
  !!s.succeeded&&Date.parse(s.succeeded)<=now&&availability(s,now)==='Available'))
}
export function emptyBrief(ready:boolean,unavailable:number,followed:number){
 if(!followed)return 'Follow a game to start your briefing.'
 if(unavailable)return 'Some official sources are unavailable or stale. Coverage is incomplete.'
 return ready?"You're all caught up.":'Your next briefing is not due yet.'
}
export const widgets=['Daily briefing','Recently published','Main game spotlight','Important updates','Continue reading','Saved articles'] as const
export type Widget=typeof widgets[number]
export type WidgetSize='compact'|'standard'|'expanded'
export type Snapshot={rows:Ranked[];digest:Ranked[];main?:string;settings:Settings;ready:boolean;unavailable:number;followed:number}
export function widgetRows(s:Snapshot,key:Widget,size:WidgetSize){
 if(s.settings.hidden.includes(key))return []
 const verified=s.rows.filter(r=>r.live||r.event)
 const by=(field:'published'|'opened'|'saved_at')=>(a:Ranked,b:Ranked)=>Date.parse(b.a[field]!)-Date.parse(a.a[field]!)
 let list:Ranked[]=[]
 switch(key){
  case 'Daily briefing':list=s.ready&&s.settings.frequency!=='Off'?s.digest.filter(r=>r.live||r.event):[];break
  case 'Recently published':list=verified.filter(r=>r.a.published).sort(by('published'));break
  case 'Main game spotlight':list=s.rows.filter(r=>r.a.game_id===s.main);break
  case 'Important updates':list=verified.filter(r=>r.important);break
  case 'Continue reading':list=s.settings.history?s.rows.filter(r=>r.a.opened).sort(by('opened')):[];break
  case 'Saved articles':list=s.rows.filter(r=>r.a.saved_at).sort(by('saved_at'));break
 }
 return list.slice(0,size==='compact'?1:size==='standard'?3:key==='Daily briefing'?160:6)
}
export const channels=['Patch notes','Gameplay changes','Known issues','Performance','Competitive'] as const
export type Channel=typeof channels[number]
export function gameIntel(rows:Ranked[],id:string,key:Channel){
 return rows.filter(r=>{
  if(r.a.game_id!==id||!(r.live||r.event))return false
  if(key==='Competitive')return r.tags.some(t=>['Competition','Competitive','Ranked'].includes(t))
  if(!r.live)return false
  if(key==='Gameplay changes')return r.major||r.tags.some(t=>['Gameplay','Balance','Movement','Ability','Equipment','Character'].includes(t))
  if(key==='Known issues')return r.tags.some(t=>['Known','Known issues'].includes(t))
  return r.tags.includes(key)||key==='Patch notes'&&r.tags.includes('Hotfix')
 }).sort((a,b)=>Date.parse(b.a.published??b.a.retrieved)-Date.parse(a.a.published??a.a.retrieved)).slice(0,12)
}
export function noticeWindow(rows:Ranked[],queue:boolean,skipSince:number){
 return queue?rows:rows.filter(r=>Date.parse(r.a.reviewed??'')>skipSince)
}
