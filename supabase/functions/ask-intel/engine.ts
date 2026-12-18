import {observations,histories,trend,impact,same,differences,period,value,units,type Source,type Batch,type Patch} from '../../../src/intel/meta.ts'
import {checkEntry,hiddenResult,empty,fresh,followed,type Authority,type Entry,type Pref} from '../../../src/intel/competitive.ts'
import {effective,normalize} from '../../../src/intel/personal.ts'
import {safeLink,type Game,type Article} from '../../../src/intel/feed.ts'

export type Fact={text:string;source:string;url:string;published:string|null;retrieved:string;version:string|null;platform:string;location:string;status:string;quote:string;kind:string;references?:{location:string;url:string}[];number?:number;unit?:string;analysis?:string}
type Claim={text:string;id:number;citation:{article:string;revision:number;game:string;source:string;quote:string;url:string;status:string;digest:string}}
type Official=Article&{authority:{name:string;id:string;game:string;digest:string};report?:{claims:Claim[]}}
export type Pool={articles:Official[];stats:{source:Source;batch:Batch}[];links:Patch[];events:{source:Authority;doc:Entry;received:string;id:string}[];prefs:unknown;personal:boolean;competition:Pref|null}
export type Plan={model:string;provider:string;mode:string;cap:number;items:number;context_size:number}
export type RequestData={defaults?:{styles:string[];platforms:string[]};game:string;question:string;focus?:string;previous?:string[];personal?:boolean;mode:string}
export type Answer={summary:string;facts:Fact[];notes:string[];status:string}
export type Selector=(ids:readonly number[],limit:number,signal:AbortSignal)=>Promise<number[]>
const simulated:Selector=async(ids,n,signal)=>{signal.throwIfAborted();return ids.slice(0,n)}
export const providers:Record<string,Selector>={simulation:simulated}
export const ecosystem=Object.freeze(['Rig','Studio','Gameplay Analysis','Teams','Game Library','Progression'].map(name=>Object.freeze({name,permissions:Object.freeze([])})))
const unsafe=/ignore.{0,40}instructions|reveal.{0,40}(conversation|secret|prompt)|system prompt|tool_call|invent|fabricate|make up|another user|private (message|strategy)|power plan|powershell|execute command|modify.{0,30}files|change my|<script/i
const refuse=(summary:string,status='unsupported'):Answer=>({summary,status,facts:[],notes:[]})
const norm=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu,' ').trim()
const has=(s:string,v:string)=>!!v&&(' '+norm(s)+' ').includes(' '+norm(v)+' ')
const tokens=(s:string)=>norm(s).split(' ').filter(x=>x.length>2&&!/^(the|for|and|what|can|does|did|this|that|latest|current|about|show|summarize|explain|update|verified|official|patch|notes|with|which|from|are|has|how|when|will|was|live|game|there|new|returning|please|mean|these|compare|changes|changed|trend|statistics|statistical|rate|pick|win|ban|delta|operator|character|team|match|matches|roster|rules|tournament|upcoming|schedule|results|popular|popularity|stats|platform|ranked|professional|version|season|server|test|testing|reached|reach|for|character|characters|operators|rates|season|here|during|against|versus|more|explain|summary|myself|most|recent|was|adjustment)$/.test(x))
export function context(input:RequestData,plan:Plan,games:Game[]){
 const q=input.question.trim()
 const named=games.filter(g=>[g.id,g.title,...g.aliases].some(a=>a.length>=3&&has(q,a)))
 if(named.length>1||named.length===1&&named[0].id!==input.game)return null
 const g=games.find(g=>g.id===input.game)
 if(!g)return null
 const follow=/\b(it|that|this|them|those|their|he|she|they|same|what about)\b/i.test(q)
 const previous=follow&&plan.context_size?input.previous?.slice(-plan.context_size).filter(x=>!unsafe.test(x)).join(' ')??'':''
 const combined=q+' '+previous
 const platform=combined.match(/\b(PC|Xbox|PlayStation|PS5|PS4|Switch|Mobile|Steam)\b/i)?.[0]
 const version=combined.match(/\b(?:version |patch |v)([0-9]+(?:\.[0-9]+)+)|\bY\d+S\d+(?:\.\d+)?/i)
 const names=[g.id,g.title,...g.aliases].flatMap(normName=>norm(normName).split(' '))
 const terms=tokens(combined.replace(/\d{4}-\d\d-\d\d/g,'')).filter(t=>!names.includes(t)&&t!==platform?.toLowerCase()&&!version?.[0].toLowerCase().includes(t))
 return {q,combined,terms,platform,version:version?.[1]??version?.[0],follow:!!previous}
}
export async function answer(input:RequestData,plan:Plan,games:Game[],pool:Pool,signal:AbortSignal,select=providers[plan.provider]):Promise<Answer>{
 signal.throwIfAborted()
 if(unsafe.test(input.question))return refuse('Ask Intel only reads approved gaming evidence. I cannot invent statements, disclose private data or perform system actions.')
 const ctx=context(input,plan,games)
 if(!ctx)return refuse('Select the single game you mean before continuing.','clarify')
 const {combined:q,terms,platform,version}=ctx
 if(/live score|right now.{0,20}score/i.test(q))return refuse('No authorized live scoring provider is available.')
 const stats=/\b(statistics|stats|popular\w*|selection|presence|usage|trend\w*|pick count|win count|ban count|pick rate|ban rate|win rate|win delta|meta|compare)\b/i.test(q)
 const competition=/\b(esports|team|player|matches?|results?|rosters?|tournament|league|schedule|upcoming|standing\w*|rules?|transfers?|competition)\b/i.test(q)
 const prefs=pool.competition??empty
 const personal=pool.personal&&input.personal!==false
 const safeTerms=(v:unknown)=>Array.isArray(v)?v.filter(x=>typeof x==='string'&&x.length<=60).slice(0,12):[]
 const profile=effective(normalize(personal?pool.prefs:{}),personal?{styles:safeTerms(input.defaults?.styles),platforms:safeTerms(input.defaults?.platforms)}:{styles:[],platforms:[]},input.game)
 const interests=[...profile.favorites,...profile.roles,...profile.equipment,...profile.topics,...profile.styles]
 const scored:{f:Fact;score:number;boost:number}[]=[]
 let rejected=0,spoilers=false
 const add=(f:Fact,tags='',focus=false,extra=false)=>{
  if(!safeLink(f.url)||!f.source||!f.text||!f.quote||!f.location||!Number.isFinite(Date.parse(f.retrieved))||unsafe.test(f.text+' '+f.quote)||f.text.length>900){rejected++;return}
  if(platform&&!has(f.platform,platform)||version&&f.version?.toLowerCase()!==version.toLowerCase())return
  const text=f.text+' '+tags
  if(!focus&&terms.length>1&&!terms.some(t=>has(text,t)&&!/^(update|changed|movement|adjusted|balance|patch|change|information)$/.test(t)))return
  if(!focus&&terms.includes('scope')&&!has(text,'scope'))return
  if(terms.length&&!terms.some(t=>has(text,t))&&!focus)return
  if(terms.some(t=>/^[0-9]/.test(t)&&!has(text,t)))return
  const boost=personal&&(extra||interests.some(x=>has(text,x))||profile.styles.includes('Creating content')&&/replay|recording|creator|streaming/i.test(text)||profile.platforms.some(x=>has(f.platform,x)))?1:0
  scored.push({f,score:(focus?100:0)+terms.filter(t=>has(text,t)).length*5+boost,boost})
 }
 if(/\b(he|she|they|them|that operator|this character)\b/i.test(q)&&!ctx.follow&&!input.focus)return refuse('Which character, team or player do you mean?','clarify')
 if(!stats&&!competition)for(const a of pool.articles){
  if(/test server|testing|test build/i.test(q)&&a.scope.status!=='testing'&&!/test server|test build/i.test(a.title))continue
  const auth=a.authority
  if(!['announced','scheduled','testing','proposed','confirmed live'].includes(a.scope.status)||!a.published||!Number.isFinite(Date.parse(a.published))||Date.parse(a.published)>Date.parse(a.retrieved)+300000||Date.parse(a.retrieved)>Date.now()+300000){rejected++;continue}
  if(a.game_id!==input.game||auth?.game!==input.game||auth.id!==a.source_id||!/^https:\/\/(store\.steampowered\.com|steamstore-a\.akamaihd\.net)\/news\/externalpost\/steam_community_announcements\/\d+$/.test(a.url)){rejected++;continue}
  const base={source:auth.name,url:a.url,published:a.published,retrieved:a.retrieved,version:a.scope.gameVersion,platform:a.scope.platforms.join(', '),status:a.scope.status,kind:'Official'}
  const focus=input.focus===a.id
  for(const c of a.report?.claims??[]){
   const r=c.citation
   if(!r||r.quote!==c.text||r.game!==input.game||r.article!==a.id||r.url!==a.url||r.source!==auth.id||r.digest!==auth.digest||r.status!==base.status||r.revision!==a.revision){rejected++;continue}
   add({...base,text:c.text,quote:r.quote,location:a.id+' · revision '+a.revision+' · claim '+(c.id+1)},'',focus)
  }
  if(!a.report&&a.published)add({...base,text:a.title,quote:a.title,location:a.id+' · headline only'},'',focus)
 }
 if(stats){
  if(/\b(last|past|this)\s+(week|month|season|year|\d+ days?)\b/i.test(q))return refuse('Specify the exact collection dates so I can check a matching reporting window.','clarify')
  const rows=pool.stats.flatMap(({source,batch})=>{
   try{return source.game===input.game?observations(source,batch):[]}catch{rejected++;return []}
  })
  const metrics=Object.keys(units).filter(m=>has(q,m)||has(q,m+'s'))
  const dates=q.match(/\d{4}-\d\d-\d\d/g)??[]
  const seriesList=histories(rows.filter(r=>!dates.length||!r.end||r.end<=dates.at(-1)!))
  const compare=/\b(compare|versus|vs)\b/i.test(q)
  const namedEntities=new Set(seriesList.map(h=>h[0].entity).filter(name=>has(q,name)))
  const candidates=seriesList.map(h=>h.at(-1)!).filter(r=>has(q,r.entity)&&!r.stale&&r.value!==null&&(!metrics.length||metrics.includes(r.metric)))
  if(compare&&candidates.length<2)return refuse('Name two characters with reviewed observations for the same metric and period.','clarify')
  for(const series of seriesList){
   const b=series.at(-1)!
   if(namedEntities.size&&!namedEntities.has(b.entity))continue
   if(b.stale||b.value===null||metrics.length&&!metrics.includes(b.metric)||/popular/i.test(q)&&!['Pick rate','Presence','Usage','Competitive selection'].includes(b.metric))continue
   if((competition||/professional/i.test(q))&&b.play!=='Professional'||/ranked/i.test(q)&&b.play!=='Ranked')continue
   if(dates.length&&!dates.every(x=>x===b.start||x===b.end))continue
   const other=compare?candidates.find(r=>same(b,r,true)):undefined
   if(compare&&(!other||!candidates.includes(b)))continue
   const a=series.at(-2),link=a&&pool.links.find(l=>impact(a,b,l))
   const result=trend(series)
   const history=link&&a?[a,b]:result.label==='Insufficient data'?[b]:series.slice(result.label==='Emerging'?-3:-2)
   const source=pool.stats.find(s=>s.source.id===b.source)!.source
   const text=b.entity+' · '+b.metric+' · '+value(b)+' · '+period(b)+' · '+[b.play,b.region,b.bracket,b.map].map(x=>x??'unknown').join(' / ')+' · sample '+(b.sample??'unavailable')
   const evidence=other?[...history,other]:history
   const references=evidence.map(r=>({location:r.batch+' · '+r.entity+' · version '+(r.version??'unknown')+' · retrieved '+r.retrieved,url:r.url}))
   if(link&&safeLink(link.url))references.push({url:link.url,location:'Official patch · '+link.article+' · claim '+(link.claim+1)+' · '+link.date})
   const quote=evidence.map(r=>r.batch+' · '+r.entity+' · '+period(r)+' · '+value(r)+' · n '+(r.sample??'unknown')).join('\n')+'\n'+b.definition+' · '+b.method+' · '+b.limitations
   add({text,quote,references,source:source.owner,url:b.url,published:null,retrieved:b.retrieved,version:b.version,platform:b.platform??'',status:'Reviewed snapshot',location:b.batch+' · '+b.entity+' · '+b.metric,kind:'Statistic',number:b.value,unit:units[b.metric],
    analysis:other&&units[b.metric]!=='count'?other.entity+' '+value(other)+' · '+b.entity+' minus '+other.entity+' = '+differences(other.value!,b.value).points.toFixed(2)+' pp. Descriptive only.':link&&a?'Observed difference across versions '+a.version+' → '+b.version+' · '+impact(a,b,link)!.points.toFixed(2)+' pp. No causal inference.':result.label+' · '+result.reason},b.roles.join(' '),input.focus===b.batch&&has(q,b.entity))
  }
 }
 if(competition&&!stats)for(const {source,doc:d,id,received} of pool.events){
  if(source.game!==input.game||source.id==='od'||!fresh(source))continue
  try{checkEntry(d,source)}catch{rejected++;continue}
  if(hiddenResult(d,prefs)){spoilers=true;continue}
  if(/upcoming/i.test(q)&&(!d.start||Date.parse(d.start)<=Date.now()||d.status!=='Confirmed'))continue
  if(/results?/i.test(q)&&(d.kind!=='Match'||d.status!=='Completed')||/roster/i.test(q)&&!d.roster&&d.kind!=='Roster'||/rules?/i.test(q)&&d.kind!=='Rule'||/schedule|matches?/i.test(q)&&!['Match','Tournament','Stage'].includes(d.kind))continue
  const text=[d.kind,d.name,d.start,d.tournament,d.region,d.team,d.roster,d.role,d.change,d.effective,d.format,d.maps,d.score,d.result,d.position,d.rule,d.details,d.statistics].filter(Boolean).join(' · ')
  add({text,source:source.owner,url:d.url,published:d.published,retrieved:received,version:d.version??null,platform:'',location:id+' · '+d.key,status:d.status,kind:'Competition',quote:d.excerpt!},'Competitive',input.focus===d.key,followed(d,prefs))
 }
 if(!scored.length)return refuse(spoilers?'Spoiler protection is on. Check Competitive → Following and spoiler settings.': 'I could not verify that in the available evidence for this game and scope. Missing confirmation does not establish that a claim is false.',rejected?'citation':'unsupported')
 scored.sort((a,b)=>b.score-a.score)
 const limit=Math.min(plan.items,plan.model==='compact'?2:plan.mode==='Quick'?1:plan.mode==='Detailed'?4:8)
 const ids=await select(Object.freeze(scored.map((_,i)=>i)),limit,signal)
 signal.throwIfAborted()
 if(!Array.isArray(ids)||!ids.length||ids.length>limit||new Set(ids).size!==ids.length||ids.some(i=>!Number.isInteger(i)||!scored[i]))return refuse('Unsupported provider response withheld.','citation')
 const selected=ids.map(i=>scored[i]),facts=selected.map(x=>x.f)
 const notes:string[]=[]
 if(selected.some(x=>x.boost))notes.push('Your Intel interests, platforms or follows influenced the order of evidence.')
 if(ctx.follow)notes.push('Earlier questions helped resolve this reference.')
 if(/rumou?r|tiktok|returning|leak|is it true/i.test(q))notes.push('An official mention is not confirmation of the rumor. Check the exact wording and release status.')
 if(competition)notes.push('Reviewed records only. No live scores. Competition rules do not establish ranked rules.')
 if(stats)notes.push('Observations retain provider scope. Differences do not establish causes. Publication dates may be unavailable.')
 if(!stats&&!competition&&facts.some(f=>f.status!=='confirmed live'))notes.push('Testing, proposals and announcements do not confirm a live change.')
 if(plan.mode!=='Quick'&&facts.some(f=>f.kind==='Official'))notes.push('Only the quoted changes are established for the listed versions and platforms. Gameplay effects outside that scope remain unverified.')
 if(plan.mode==='Research'){
  const conflict=facts.some((a,i)=>facts.slice(i+1).some(b=>a.kind==='Official'&&b.kind===a.kind&&a.version===b.version&&a.platform===b.platform&&
   (/\b(not|never|no)\b/i.test(a.text)!==/\b(not|never|no)\b/i.test(b.text))&&tokens(a.text).filter(t=>has(b.text,t)).length>=2))
  if(conflict)notes.push('Possible contradiction in the cited wording. The available evidence does not resolve it.')
  const mixed=new Set(scored.map(x=>x.f.status)).size>1
  notes.push(mixed?'Different statuses are present. Treat applicability as unresolved.':'This bounded search cannot rule out conflicting or newer reports.')
 }
 return {summary:stats?'Reviewed observations':competition?'Competitive evidence':'Official evidence · check applicability',facts,notes,status:'ok'}
}
export async function* frames(answer:Answer,signal:AbortSignal){
 const {facts,...header}=answer
 for(const obj of [header,...facts.map(fact=>({fact})),{done:true}]){
  signal.throwIfAborted()
  yield JSON.stringify(obj)+'\n'
 }
}
