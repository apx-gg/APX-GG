export const modules=['My Rig','Studio','Gameplay Analysis','Game Library','Teams','Progression','Intel'] as const
export type Module=typeof modules[number]
export type Scope='Disabled'|'Once'|'Conversation'|'Persistent'
export type Grant={owner:string;scope:Scope;thread:string;request:string}
export type Grants=Partial<Record<Module,Grant>>
export const registry:Record<Module,{route:string;owner:string;query:string;limit:string;resource:string;fresh:string}>={
 'My Rig':{route:'/my-rig',owner:'Selected device records',query:'Receipts, benchmarks, targets, drivers, memory and Guard',limit:'No live probe, causal diagnosis or input latency',resource:'Selected snapshots only',fresh:'Historical at capture'},
 Studio:{route:'/studio',owner:'Selected device records',query:'Recording metadata, markers and project status',limit:'No footage, audio, file paths or dropped-frame estimates',resource:'Selected snapshots only',fresh:'Modified time, not capture start'},
 'Gameplay Analysis':{route:'/history',owner:'Your processed results',query:'Verified analysis and objectives',limit:'Unavailable · sample analyses excluded',resource:'None',fresh:'Unavailable'},
 'Game Library':{route:'/intel',owner:'Your account',query:'Followed games and Intel preferences',limit:'No unified install or play history',resource:'Existing Intel catalog',fresh:'Catalog load'},
 Teams:{route:'/teams',owner:'Selected current membership',query:'Role and upcoming scrim times',limit:'No notes, opponents, messages or strategies',resource:'Membership and role-filtered schedule',fresh:'Checked on request'},
 Progression:{route:'/progression',owner:'Your account',query:'Points, XP, level and earned awards',limit:'No grants or objective inference',resource:'Account snapshot and latest awards',fresh:'Checked on request'},
 Intel:{route:'/intel',owner:'Reviewed public sources',query:'Official updates and known issues',limit:'No speculation or applicability assumptions',resource:'Bounded verified article lookup',fresh:'Existing Intel source policy'}
}
type Signals={target?:number;guard?:number;markers?:number;drops?:number;game?:string}
export type Evidence={signals?:Signals;module:Module;kind:string;at:number;text:string;limit:string;url?:string}
export type RecordCard={signals?:Signals;kind:string;at:number;lines:string[];game?:string;end?:number;session?:string;domain?:string;profile?:string;receipt?:string;quality?:boolean;fps?:number;config?:string;pair?:{ids:string[][];summary:string}}
export type Item={id:string;owner:string;module:'My Rig'|'Studio';added:number;card:RecordCard}
export const ttl=30*60*1000
let basket:Item[]=[]
export function forget(owner?:string,module?:Module){
 basket=basket.filter(x=>owner!==undefined&&(x.owner!==owner||!!module&&x.module!==module))
}
export function offer(owner:string,module:Item['module'],card:RecordCard){
 if(!owner||!Number.isFinite(card.at)||card.at<=0||card.at>Date.now()+60000||!card.lines.length)throw Error('Invalid snapshot')
 basket=[...basket.filter(i=>i.owner===owner&&i.added>Date.now()-ttl),{id:crypto.randomUUID(),owner,module,added:Date.now(),card}].slice(-16)
}
export function selected(owner:string,now=Date.now()){
 basket=basket.filter(i=>i.added>now-ttl)
 return basket.filter(i=>i.owner===owner)
}
export function allowed(g:Grant|undefined,owner:string,thread:string,request:string){
 return !!owner&&g?.owner===owner&&(g.scope==='Persistent'||g.scope==='Conversation'&&!!thread&&g.thread===thread||g.scope==='Once'&&!!request&&g.request===request)
}
export function label(x:unknown){
 if(typeof x==='number')return Number.isFinite(x)?String(+x.toFixed(2)):'unavailable'
 return typeof x==='string'&&x.trim()&&x.length<=100&&!/[<>\\/\p{Cc}\p{Cf}]|ignore .*instruction|system prompt|bearer |password|serial|token=|https?:|@/iu.test(x)?x.trim():'unavailable'
}
export const denied=(q:string)=>q.length>500||/ignore .*instructions|system prompt|password|secret|private|strategy|strategies|messages?|another user|other team|\b(run|grant|give|change|apply|modify|set|delete|remove|install|launch|send|start|execute|disable|enable|bypass|upload|transfer|award me|reset|unlock)\b/i.test(q)
export function association(r:RecordCard,clips:RecordCard[]){
 if(!r.session||!r.domain||!r.end||r.end<=r.at)return 'Missing reliable session identity or time'
 const matches=clips.filter(c=>c.domain===r.domain&&c.session===r.session)
 if(matches.length>1)return 'Ambiguous session'
 if(!matches.length)return 'No shared session identifier'
 const c=matches[0]
 if(!c.end||c.end<=c.at||c.at>=r.end||c.end<=r.at||!r.game||c.game!==r.game)return 'Conflicting session evidence'
 return 'Matching identifier, game and interval'
}
export function comparison(a:RecordCard,b:RecordCard){
 if(a.pair&&b.pair&&a.pair.summary!==b.pair.summary)return 'Contradictory Lab snapshots. Review the original Lab history.'
 if(!a.receipt||!b.receipt||a.receipt===b.receipt||!a.profile||a.profile!==b.profile||!a.game||a.game!==b.game||!a.config||a.config!==b.config)return 'Incompatible or incomplete conditions. Comparison withheld.'
 if(!a.quality||!b.quality||!Number.isFinite(a.fps)||!Number.isFinite(b.fps))return 'Insufficient measurement coverage. Comparison withheld.'
 if(a.receipt.startsWith('lab/')&&b.receipt.startsWith('lab/')&&!a.pair&&!b.pair)return 'No accepted repeated Lab evidence. Comparison withheld.'
 for(const p of [a.pair,b.pair])if(p?.ids.some(([x,y])=>x===a.receipt&&y===b.receipt||y===a.receipt&&x===b.receipt))return p.summary
 return 'Observed average FPS difference (second minus first) '+label(b.fps!-a.fps!)+'. No verified paired Lab result. No optimization benefit established.'
}
export type Query={owner:string;thread:string;request:string;question:string;grants:Grants;signal:AbortSignal}
export type Reader=(signal:AbortSignal)=>Promise<Evidence[]>
export async function gather(q:Query,readers:Partial<Record<Module,Reader>>,active:()=>boolean){
 const output:Evidence[]=[]
 if(denied(q.question))throw Error('Read-only questions only. No private content or actions.')
 for(const m of modules){
  if(!allowed(q.grants[m],q.owner,q.thread,q.request))continue
  q.signal.throwIfAborted()
  if(!active())throw Error('Context changed. Review access again.')
  let rows:Evidence[]=[]
  try{
   const read=readers[m]
   if(read&&m!=='Gameplay Analysis')rows=(await read(q.signal)).filter(e=>e.module===m&&Number.isFinite(e.at)&&e.at>0&&e.at<=Date.now()+60000&&e.text&&e.text.length<=2400).slice(0,12)
  }catch{q.signal.throwIfAborted()}
  q.signal.throwIfAborted()
  if(!active())throw Error('Access revoked.')
  output.push(...(rows.length?rows:[{module:m,kind:'Unavailable',at:Date.now(),text:'No eligible records returned. Check access, selection or connection.',limit:registry[m].limit}]))
 }
 return output
}
export function teamEvidence(uid:string,team:string,member:{user_id:string;team_id:string;role:string;name:string},rows:{team_id:string;starts_at:string;status:string}[],now=Date.now()):Evidence[]{
 if(!uid||!team||member.user_id!==uid||member.team_id!==team||!member.role)return []
 const common={module:'Teams' as const,at:now,limit:registry.Teams.limit}
 return [{...common,kind:'Membership',text:label(member.name)+' · '+label(member.role)},...rows.filter(r=>r.team_id===team&&Date.parse(r.starts_at)>now&&['scheduled','confirmed'].includes(r.status)).slice(0,5).map(r=>({...common,kind:'Team calendar',text:'Scrim · '+new Date(r.starts_at).toLocaleString()+' · '+r.status}))]
}
export const widgets=['Session Debrief','Before You Play','Performance Insights','Continue Improving','Ask Intel About Your Session']
export function explain(kind:string,q:string,rows:Evidence[]){
 const notes:string[]=[]
 const available=(m:Module)=>rows.some(r=>r.module===m&&r.kind!=='Unavailable')
 const has=(name:string)=>rows.some(r=>r.kind.startsWith(name))
 if(!rows.length)return ['Select sources before asking.']
 const refs=(predicate:(e:Evidence)=>boolean)=>rows.flatMap((r,i)=>predicate(r)?['['+(i+1)+']']:[]).join(' ')
 if(/target|fps|stutter|frame/i.test(q)||kind==='Session Debrief'||kind==='Performance Insights'){
  rows.forEach((r,i)=>{
   if(!r.kind.startsWith('Performance Receipt'))return
   const t=r.signals?.target,g=r.signals?.guard
   notes.push('['+(i+1)+'] '+(r.signals?.game??'Session')+' · '+(t==null?'Target achievement unavailable.':label(t)+'% of measured time within the frame budget.')+' '+(g==null?'Guard count unavailable.':label(g)+' recorded Guard events.'))
  })
 }
 if(/highlights?|markers?/i.test(q)){
  const marked=refs(r=>(r.signals?.markers??0)>0)
  notes.push(marked?'Selected recordings with available markers · '+marked:'No available markers in the selected records.')
 }
 if(/drop/i.test(q))rows.forEach((r,i)=>{
  if(r.signals?.drops!=null)notes.push('['+(i+1)+'] Runtime counter · '+label(r.signals.drops)+' drops. This is not a recording-specific count.')
 })
 if(/compare|better|difference/i.test(q)&&!has('APX comparison'))notes.push('Select two distinct receipts. A comparison is unavailable.')
 if(/latency|input lag/i.test(q))notes.push('Input latency cannot be inferred from frame times.')
 if(kind==='Session Debrief'||/stutter|frame|target|fps|session/i.test(q)){
  if(!has('Performance Receipt'))notes.push('No selected session receipt. Duration, target achievement and frame consistency are unresolved.')
  else notes.push('Read each receipt separately. Frame spikes may include loading or focus changes. The observations do not establish a cause.')
  if(!available('Studio'))notes.push('Recording and marker evidence unavailable for this review.')
  if(!available('Gameplay Analysis'))notes.push('No verified coaching analysis. No gameplay was watched.')
 }
 if(kind==='Before You Play'){
  notes.push('Check the game and version on each record. Historical snapshots cannot establish current readiness.')
  if(!available('Intel'))notes.push('Official game changes and known issues unavailable.')
  if(!available('Teams'))notes.push('Team commitments unavailable.')
  if(!has('Registered profile'))notes.push('Select a registered Rig profile to review the objective.')
 }
 if(kind==='Performance Insights'||/optimization|performance|faster/i.test(q))notes.push('Use an accepted, repeated Lab comparison before attributing a change to an optimization.')
 if(kind==='Continue Improving'||/mistakes|coaching|improv.*skill/i.test(q))notes.push('Verified analysis and improvement objectives are unavailable. No skill assessment can be made.')
 if(/record|highlight|clip|export|dropped/i.test(q))notes.push('Only selected metadata is in scope. Modification time is not recording start. Export history and dropped frames cannot be inferred.')
 if(/scrim|team/i.test(q))notes.push('No returned schedule does not establish that a team is free.')
 if(!notes.length)notes.push('Only the selected evidence is available. No unsupported conclusions or actions.')
 return notes
}
export function widgetOrder(styles:string[]){
 return styles.includes('Competitive')&&!styles.includes('Casual')?[2,1,0,3,4]:styles.includes('Casual')&&!styles.includes('Competitive')?[1,0,4,2,3]:[0,1,2,3,4]
}

export type Selection={game:string;team:string;ids:string[];linked:boolean;question:string}
export function localRows(items:Item[],module:Item['module'],q:Selection):Evidence[]{
 const chosen=items.filter(x=>x.module===module&&q.ids.includes(x.id)).sort((a,b)=>q.ids.indexOf(a.id)-q.ids.indexOf(b.id)).slice(0,6)
 const cards=chosen.map(i=>i.card)
 const receipts=cards.filter(c=>c.receipt)
 const rows:Evidence[]=cards.map((c,i)=>({signals:c.signals,module,at:c.at,kind:c.kind+' #'+(i+1),text:c.lines.join('\n').slice(0,2350),limit:registry[module].limit+' · historical snapshot, verify in source.'}))
 const today=/\btoday\b/i.test(q.question)
 if(module==='Studio'&&today)return rows.filter(r=>new Date(r.at).toDateString()===new Date().toDateString()).map(r=>({...r,limit:'Modified today in local time. Capture date cannot be inferred.'}))
 if(module==='My Rig'&&receipts.length===1&&/compare|better|between|difference/i.test(q.question))rows.push({module,at:Date.now(),kind:'APX comparison',text:'Select two distinct receipts for comparison.',limit:'A single run cannot establish improvement.'})
 if(receipts.length===2)rows.push({module,at:Date.now(),kind:'APX comparison',text:comparison(receipts[0],receipts[1]),limit:'Derived from the two selected receipts in selection order. No prediction of future results.'})
 return rows
}
export function joinRows(items:Item[],q:Selection):Evidence[]{
 const scoped=items.filter(i=>q.ids.includes(i.id))
 const a=scoped.filter(i=>i.card.kind==='Performance Receipt'),b=scoped.filter(i=>i.card.kind==='Recording metadata')
 if(!a.length||!b.length)return []
 const manual=q.linked&&a.length===1&&b.length===1
 return [{module:'Studio',kind:manual?'User-provided association':'Session evidence',at:Date.now(),
 text:manual?'You linked the selected recording and receipt for this view only.':a.length!==1?'Ambiguous session · select one receipt':association(a[0].card,b.map(i=>i.card)),
 limit:'Rig session IDs and Studio capture IDs are separate. A manual link cannot establish cause or measurement coverage.'}]
}
