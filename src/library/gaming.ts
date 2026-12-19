import type {Activity} from './launch.ts'
import type {StudioRecordingFile} from '../studio/types.ts'
import {differences,measurements,type PerformanceReceipt} from '../rig/performanceReceipt.ts'

export const defaults={tracking:false,media:false,performance:false,notify:false,days:90}
export type Privacy=typeof defaults
export type RecordRow={
 id:string;game:string;name:string;installation:string;profile:string;source:'APX'|'External'
 start:number;end?:number;state:'Active'|'Completed'|'Interrupted';launch:string;named?:string
 favorite:boolean;note:string;rig?:string;capture?:string;studio?:string
 events:{at:number;text:string}[];omit:string[]
}
export type Store={prefs:Privacy;rows:RecordRow[]}
export type Command={action:'list'}|{action:'privacy';prefs:Privacy}|{action:'delete';id:string}|
 {action:'edit';id:string;note?:string;favorite?:boolean;omit?:string}
export function privacy(v:Privacy){
 if(!v||![7,30,90,180,365].includes(v.days)||[v.tracking,v.performance,v.media,v.notify].some(b=>typeof b!=='boolean'))throw Error('Invalid session preferences')
 return {tracking:v.tracking,performance:v.performance,media:v.media,notify:v.notify,days:v.days}
}
export function prune(store:Store,now:number){
 store.rows=store.rows.filter(r=>r.state==='Active'||(r.end??r.start)>=now-store.prefs.days*86400000)
  .sort((a,b)=>b.start-a.start)
 const live=store.rows.filter(r=>r.state==='Active')
 store.rows=live.concat(store.rows.filter(r=>r.state!=='Active').slice(0,500-live.length))
}
export function update(store:Store,cmd:Command,now:number){
 if(cmd.action==='privacy'){
  store.prefs=privacy(cmd.prefs)
  for(const r of store.rows){
   if(!store.prefs.tracking&&r.state==='Active')r.state='Interrupted'
   if(!store.prefs.media){delete r.capture;delete r.studio;r.omit=r.omit.filter(k=>k==='rig');r.events=r.events.filter(e=>!e.text.startsWith('Studio'))}
   if(!store.prefs.performance)delete r.rig
  }
 }else if(cmd.action==='delete'){
  store.rows=store.rows.filter(r=>r.id!==cmd.id)
 }else if(cmd.action==='edit'){
  const r=store.rows.find(r=>r.id===cmd.id)
  if(!r)throw Error('Session expired')
  if(typeof cmd.note==='string')r.note=cmd.note.slice(0,2000)
  if(typeof cmd.favorite==='boolean')r.favorite=cmd.favorite
  if(typeof cmd.omit==='string'&&/^(rig|media|file:[a-zA-Z0-9._-]{1,160})$/.test(cmd.omit)){
   const k=cmd.omit
   r.omit=r.omit.includes(k)?r.omit.filter(x=>x!==k):[...r.omit,k].slice(-100)
  }
 }else if(cmd.action!=='list')throw Error('Unsupported session operation')
 prune(store,now)
}
export function ingest(store:Store,a:Activity,game:string,name:string,enabledAt:number){
 const s=a.session
 if(!store.prefs.tracking||!s?.confirmed||s.confirmed<enabledAt)return false
 let r=store.rows.find(v=>v.id===s.id)
 if(!r){
  if(!['Running','Already running'].includes(a.state))return false
  r={id:s.id,game,name,profile:a.profile,installation:a.installation,source:a.requested===null||a.state==='Already running'?'External':'APX',
   start:s.confirmed,state:'Active',favorite:false,note:'',launch:'Play Only',events:[],omit:[]}
  store.rows.unshift(r)
 }
 const before=JSON.stringify(r)
 const event=(at:number,text:string)=>{
  if(at>=r!.start&&!r!.events.some(e=>e.text===text)&&r!.events.length<40)r!.events.push({at,text})
 }
 event(r.start,'Game detected')
 if(s.named&&r.source==='APX')r.named=s.named
 if(s.plan)r.launch=[s.plan.monitor&&'My Rig',s.plan.quiet&&'Notifications',s.plan.capture!=='Off'&&'Studio',s.plan.mode!=='Unchanged'&&s.plan.mode].filter(Boolean).join(' · ')||'Play Only'
 if(store.prefs.performance&&s.rig)r.rig=s.rig.id
 if(store.prefs.media&&s.capture?.id){
  r.capture=s.capture.id;r.studio=s.capture.status
  if(s.capture.startedAt)event(s.capture.startedAt,'Studio recording started')
  if(s.capture.finalizedAt)event(s.capture.finalizedAt,'Studio recording finalized')
 }
 for(const c of s.changes){
  if(c.verified!==undefined)event(c.at,c.key+' verified')
  if(c.finishedAt)event(c.finishedAt,c.key+' · '+c.outcome)
 }
 if(r.state==='Active'){
  if(a.state==='Exited'&&a.exited&&a.exited>=r.start){r.state='Completed';r.end=a.exited;event(a.exited,'Exit confirmed')}
  else if(a.state!=='Running'&&a.state!=='Already running'){r.state='Interrupted';event(a.observed,'Observation interrupted')}
 }
 return before!==JSON.stringify(r)
}
// Export public-facing fields only. Notes are free text and require separate opt-in.
export function exportRows(rows:RecordRow[],notes=false){
 const clean=(text:string)=>text.replace(/(?:[a-z]:[\\/]|\\\\|file:\/\/|\/(?:home|Users|mnt)\/)[^\r\n]*/gi,'[private path]')
 return rows.map(r=>({game:clean(r.name),start:new Date(r.start).toISOString(),end:r.end?new Date(r.end).toISOString():null,
  durationMs:duration(r),state:r.state,launch:clean(r.launch),source:r.source,favorite:r.favorite,
  ...(notes?{note:clean(r.note)}:{}),
  events:r.events.filter(e=>!r.omit.includes('media')||!e.text.startsWith('Studio')).map(e=>({at:e.at,text:clean(e.text)}))}))
}
export function duration(r:RecordRow){return r.state==='Completed'&&r.end&&r.end>=r.start?r.end-r.start:null}
export function summary(rows:RecordRow[],now=Date.now()){
 const times=new Map<string,number>()
 let total=0,count=0,week=0,month=0
 for(const r of rows){
  const ms=duration(r)
  if(ms===null)continue
  total+=ms;count++
  times.set(r.name,(times.get(r.name)??0)+ms)
  week+=Math.max(0,r.end!-Math.max(now-7*86400000,r.start))
  month+=Math.max(0,r.end!-Math.max(now-30*86400000,r.start))
 }
 return {total,count,week,month,average:count?total/count:null,top:[...times].sort((a,b)=>b[1]-a[1]).slice(0,3)}
}
export function mediaFor(r:RecordRow,files:StudioRecordingFile[]){
 if(!r.capture||r.omit.includes('media'))return []
 return files.filter(f=>f.status==='ready'&&(f.captureSessionId===r.capture||f.replayOfSessionId===r.capture)&&!r.omit.includes('file:'+f.id))
}
export function receiptFor(r:RecordRow,items:PerformanceReceipt[]){
 if(!r.rig||r.omit.includes('rig'))return
 return items.find(i=>i.source==='Gameplay'&&i.profile===r.profile&&i.id==='game/'+r.rig&&i.session===r.rig)
}
export function metrics(r:PerformanceReceipt){
 const values:Record<string,number>={}
 for(const [k,v] of Object.entries(measurements(r)))if(typeof v==='number'&&Number.isFinite(v))values[k]=v
 for(const [k,s] of Object.entries(r.context.totals))if(s&&s.n&&Number.isFinite(s.mean))values[k]=s.mean
 return values
}
export function compare(a:RecordRow,b:RecordRow,items:PerformanceReceipt[]){
 const x=receiptFor(a,items),y=receiptFor(b,items)
 if(a.id===b.id||a.game!==b.game||a.installation!==b.installation||duration(a)===null||duration(b)===null)return {issues:['Different installation, duplicate or incomplete session']}
 if(!x||!y)return {issues:['Matching performance receipts unavailable']}
 const issues=differences(x,y)
 const left=x.context.machine?.conditions as Record<string,unknown>|undefined
 const right=y.context.machine?.conditions as Record<string,unknown>|undefined
 for(const field of ['version','graphics','cap','scenario']){
  const l=left?.[field],r=right?.[field]
  if(typeof l!=='string'||typeof r!=='string'||!l.trim()||!r.trim())issues.push('missing '+field)
  else if(l!==r)issues.push(field+' differs ('+l+' vs '+r+')')
 }
 if(x.objective!==y.objective)issues.push('target '+x.objective+' vs '+y.objective)
 if(!x.frames||!y.frames||![x.frames.average,y.frames.average].every(v=>Number.isFinite(v)&&v>0))issues.push('missing FPS measurements')
 if(!x.context.machine?.cpu||!x.context.machine.gpu?.length||!x.context.machine.conditions||x.objective==null)issues.push('Incomplete machine, settings or target evidence')
 if(issues.length)return {issues}
 const first=metrics(x),second=metrics(y)
 return {issues,delta:Object.entries(first).filter(([k])=>Number.isFinite(second[k])).map(([k,n])=>[k,n-second[k]] as const)}
}
