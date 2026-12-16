import type {Observation} from './meta.ts'
export const sections=['Overview','Schedule','Matches','Teams','Players','Standings','Competitive updates','Following']
export const categories=['Upcoming','Results','Tournaments','Rosters','Rules','Revisions','Cancellations']
export const kinds=['Region','League','Organizer','Tournament','Stage','Team','Player','Roster','Match','Standing','Rule','Announcement']
export const followable=['Region','League','Tournament','Team','Player']
export type Authority={id:string;game:string;owner:string;url:string;rights:string;enabled:boolean;hours:number;success:string|null;failed:boolean}
export type Entry={key:string;kind:string;name:string;status:string;url:string;published:string|null;refs:string[];proof:Record<string,string>;replaces?:string;
 start?:string;effective?:string;region?:string;tournament?:string;format?:string;maps?:string;score?:string;result?:string;broadcast?:string;role?:string;change?:string;version?:string;rule?:string;position?:string;details?:string;major?:string;statistics?:string;meta?:string;roster?:string;team?:string;excerpt?:string}
export type RecordRow={id:string;source:string;game:string;doc:Entry;received:string;state:string}
export type Pref={follows:string[];alerts:string[];spoilers:boolean}
export const empty:Pref={follows:[],alerts:[],spoilers:true}
const key=/^[a-z]+:[a-z0-9_-]{1,70}$/
function assert(v:unknown):asserts v{if(!v)throw Error('Unsupported competitive evidence')}
function date(v:string){
 assert(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)&&new Date(v).toISOString()===v.slice(0,-1)+'.000Z')
}
function clean(v:string){
 assert(typeof v==='string'&&v.length<=600&&v.trim()===v&&v.length&&!/[<>\p{Cc}\p{Cf}]|ignore .*instructions|system prompt|tool_call|unconfirmed|rumou?r|reportedly|negotiations|leaked|javascript:/iu.test(v))
}
export function checkEntry(d:Entry,s:Authority){
 const url=new URL(d.url),root=new URL(s.url)
 assert(s.enabled&&url.protocol==='https:'&&url.origin===root.origin&&url.href===d.url&&!url.username&&!url.password&&!url.hash&&!url.search&&(url.pathname===root.pathname||url.pathname.startsWith(root.pathname.replace(/\/$/,'')+'/')))
 assert(kinds.includes(d.kind)&&key.test(d.key)&&d.key.startsWith(d.kind.toLowerCase()+':'))
 assert(['Confirmed','Tentative','Postponed','Cancelled','Completed'].includes(d.status))
 assert(Array.isArray(d.refs)&&d.refs.length<=60&&d.refs.every(v=>key.test(v)&&v!==d.key)&&new Set(d.refs).size===d.refs.length)
 assert(d.proof&&typeof d.proof==='object'&&!Array.isArray(d.proof))
 if(s.id==='od')assert(d.kind==='Match'&&d.published===null&&d.status==='Completed')
 else {assert(d.published&&d.excerpt);clean(d.excerpt);date(d.published);assert(Date.parse(d.published)<=Date.now())}
 if(d.start)date(d.start)
 if(d.effective)date(d.effective)
 if(d.meta)assert(d.tournament&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(d.meta))
 if(d.replaces)assert(/^[a-f0-9-]{36}$/.test(d.replaces))
 assert(d.name&&d.kind&&d.status)
 if(d.kind==='Player'||d.kind==='Team')assert(d.status==='Confirmed')
 if(d.score||d.result)assert(d.kind==='Match'&&d.status==='Completed')
 if(d.status==='Completed'&&d.start)assert(Date.parse(d.start)<=Date.now())
 if(d.kind==='Roster')assert(d.status==='Confirmed'&&['Signing','Departure','Transfer','Stand-in','Coaching','Restructuring','Retirement','Lineup'].includes(d.change??'')&&d.refs.some(x=>x.startsWith('team:')||x.startsWith('player:')))
 if(d.kind==='Rule')assert(d.rule&&d.tournament&&d.status==='Confirmed')
 if(d.kind==='Standing')assert(d.position&&d.tournament)
 if(d.kind==='Announcement')assert(d.status==='Confirmed')
 if(d.broadcast){
  const b=new URL(d.broadcast)
  assert(b.protocol==='https:'&&!b.username&&!b.password&&!b.port&&[root.hostname,'www.twitch.tv','www.youtube.com'].includes(b.hostname))
 }
 for(const [field,v] of Object.entries(d)){
  if(['key','url','refs','proof','replaces','excerpt'].includes(field)||field==='published'&&v===null)continue
  assert('kind name status published start effective region tournament format maps score result broadcast role change version rule position details major statistics meta roster team'.split(' ').includes(field))
  assert(typeof v==='string');clean(v);clean(d.proof[field]);assert(d.proof[field].includes(v))
 }
 for(const [k,v] of Object.entries(d.proof)){assert(Object.hasOwn(d,k)||d.refs.includes(k));clean(v)}
 for(const ref of d.refs)assert(d.proof[ref])
 if(s.id!=='od')for(const text of Object.values(d.proof))assert(d.excerpt!.includes(text))
 if(d.roster||d.team)assert(d.kind==='Team'||d.kind==='Player'||d.kind==='Roster')
 return d
}
export function localTime(v?:string|null,zone?:string){
 return v?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'long',timeZone:zone}).format(new Date(v)):'Time unavailable'
}
export const fresh=(s:Authority,now=Date.now())=>s.enabled&&!s.failed&&!!s.success&&now-Date.parse(s.success)<=s.hours*3600000
export const followed=(d:Entry,p:Pref)=>[d.key,...d.refs].some(k=>p.follows.includes(k))
export function priority(d:Entry,p:Pref,styles:string[],gameFollowed:boolean){
 return (followed(d,p)?100:0)+(gameFollowed||p.follows.includes('game')?10:0)+(styles.includes('Competitive')&&['Match','Roster','Rule'].includes(d.kind)?5:0)+(styles.includes('Casual')&&d.major==='Yes'?8:0)
}
export const hiddenResult=(d:Entry,p:Pref)=>p.spoilers&&(d.status==='Completed'||['Standing','Announcement','Roster','Rule'].includes(d.kind))
export function notice(d:Entry,p:Pref,now=Date.now()){
 if(!d.published||(!followed(d,p)&&!p.follows.includes('game'))||d.status==='Tentative')return
 const soon=d.kind==='Match'&&d.status==='Confirmed'&&d.start&&Date.parse(d.start)>now&&Date.parse(d.start)<=now+86400000&&d.refs.some(k=>k.startsWith('team:')&&p.follows.includes(k))
 if(!soon&&now-Date.parse(d.published)>7*86400000)return
 const c=d.status==='Cancelled'?'Cancellations':d.status==='Postponed'||d.replaces?'Revisions':soon?'Upcoming':
 d.kind==='Match'&&d.status==='Completed'?'Results':d.kind==='Roster'?'Rosters':d.kind==='Rule'?'Rules':['Tournament','Announcement'].includes(d.kind)?'Tournaments':''
 return p.alerts.includes(c)?c:undefined
}
export function professional(rows:Observation[],game:string,batch:string){
 return rows.filter(r=>r.game===game&&r.play==='Professional'&&r.batch===batch&&!r.stale)
}
export const chronological=(a:Entry,b:Entry)=>a.start&&b.start?a.start.localeCompare(b.start):Number(!a.start)-Number(!b.start)
export const widgetNames=['Upcoming matches','Followed teams','Tournament calendar','Competitive headlines','Recent results','Professional Meta Watch']
