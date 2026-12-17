import {intelligence} from './operations.ts'
import {AskEntry} from './AskEntry.tsx'
import {confirmed,depths,selectPersonal,type Depth,type Effective} from './personal.ts'
import {useEffect,useState} from 'react'
import {supabase} from '../lib/supabase.ts'
import {secondaryButton,card} from '../styles/ui.ts'
import {safeLink,type Article,type Scope} from './feed.ts'

type Citation=Scope&{name:string;quote:string;url:string;revision:number;published:string|null;retrieved:string;article:string;game:string;source:string;digest:string}
type Claim={citation:Citation;id:number;text:string;start:number;end:number;tags:string[];values:{literal:string}[];previous:string|null;updated:string|null;impact:string;relevance:string;reason:string}
const labels={competitive:'Competitive impact',casual:'Casual impact',creator:'Creator relevance',practice:'Suggested adjustments'}
type Report={claims:Claim[];version:string;revision:number;mode:string;url:string;verified_at:string;processed:string;plan:{summary:number[]};perspectives:Record<keyof typeof labels,{id:number;message:string}[]>}
const date=(s:string)=>new Date(s).toLocaleString()
const button=secondaryButton+' motion-reduce:transition-none'
function Reference({claim:c}:{claim:Claim}){
 const ref=c.citation
 return <details className="my-1 text-sm">
  <summary className="w-fit cursor-pointer text-accent-soft hover:underline">[{c.id+1}] Inspect official evidence</summary>
  <div className="mt-2 space-y-2 rounded-lg border border-line bg-card p-3">
   <p className="font-medium">{ref.name} · {ref.status} · Revision {ref.revision}</p>
   <blockquote className="break-words border-l-2 border-accent pl-3">{ref.quote}</blockquote>
   <p className="text-xs text-muted">Version {ref.gameVersion??'unspecified'} · {ref.platforms.length?'Platforms mentioned: '+ref.platforms.join(', '):'Platform unspecified'}</p>
   <p className="text-xs text-muted">Published {ref.published?date(ref.published):'unavailable'} · Retrieved {date(ref.retrieved)} · Text offsets {c.start}–{c.end}</p>
   {safeLink(ref.url)&&<a className="text-accent-soft underline" href={safeLink(ref.url)} target="_blank" rel="noopener noreferrer">Open official source</a>}
  </div>
 </details>
}
function PersonalSection({r,g}:{r:Report;g:Effective}){
 const selected=selectPersonal(r.claims,g)
 const messages=Object.entries(r.perspectives).flatMap(([key,items])=>items.filter(item=>
  key==='practice'?selected.some(c=>c.id===item.id):g.styles.includes(key==='competitive'?'Competitive':key==='creator'?'Creating content':'Casual')))
 if(!selected.length&&!messages.length)return null
 return <section className="space-y-2 rounded-lg border border-line p-3"><h3 className="font-semibold">What this means for you.</h3>
  {selected.map(c=><div key={c.id}>Official change matching your preferences · {c.text}<Reference claim={c}/></div>)}
  {messages.map((m,i)=><div key={i}>APX interpretation · {m.message}<Reference claim={r.claims[m.id]}/></div>)}
 </section>
}
function RevisionHistory({report}:{report:Report}){
 const [rows,set]=useState<{revision:number;recorded:string;corrects:number}[]|null>()
 useEffect(()=>{
  const c=new AbortController()
  void (async()=>{
   try{
    const {data,error}=await supabase!.rpc('intel_reader_history',{article:report.claims[0].citation.article,rev:report.revision}).abortSignal(c.signal)
    if(!c.signal.aborted)set(!error&&Array.isArray(data)&&data.length?data:null)
   }catch{if(!c.signal.aborted)set(null)}
  })()
  return ()=>c.abort()
 },[report])
 return <div className="space-y-1"><h4>Revision and correction history</h4>
  {rows?rows.map(row=><p key={row.revision}>Revision {row.revision} · Recorded {date(row.recorded)}{row.corrects?' · Replaces '+row.corrects+' earlier announcement(s)':''}</p>):<p>{rows===null?'History unavailable.':'Checking history…'}</p>}
 </div>
}
function Breakdown({report:r,preference,allowed}:{report:Report;preference?:Effective;allowed:boolean}){
 const [depth,read]=useState<Depth>(preference?.depth??'Standard')
 const [compact,toggle]=useState(depth!=='Detailed')
 const known=r.claims.filter(c=>c.tags.includes('Known'))
 return <div className="space-y-4 border-t border-line pt-4 text-sm">
  <label>Reading depth <select className="rounded border border-line bg-card p-1" value={depth} onChange={e=>{read(e.target.value as Depth);toggle(e.target.value!=='Detailed')}}>{depths.map(d=><option key={d}>{d}</option>)}</select></label>
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-semibold">Quick summary · Official excerpts</h3>
   <button className={button} aria-pressed={compact} onClick={()=>{if(depth==='Quick')read('Standard');toggle(!compact)}}>Compact reading</button>
  </div>
  <p>Release status · {r.claims[0].citation.status} · {r.claims[0].citation.name}</p>
  {r.plan.summary.map(id=><div key={id}><blockquote className="break-words border-l-2 border-accent pl-3">{r.claims[id].text}</blockquote><Reference claim={r.claims[id]}/></div>)}
  {depth!=='Quick'&&<>
  {preference&&allowed&&<PersonalSection r={r} g={preference}/>}
  <details open={!compact}><summary className="cursor-pointer font-medium">What changed · Detailed breakdown</summary>
   {r.claims.map(c=><div key={c.id} className="my-3 space-y-1 rounded-lg border border-line p-3">
    <p className="text-xs text-muted">#{c.id+1} · {c.tags.join(' / ')} · Source offsets {c.start}–{c.end}</p>
    <blockquote className="break-words">{c.text}</blockquote><Reference claim={c}/>
    {c.previous!==null&&c.updated!==null?<p>Previous {c.previous} → Updated {c.updated}</p>:c.values.length>0&&<p>Source values · {c.values.map(v=>v.literal).join(' · ')}</p>}
    <p className="text-accent-soft">APX assessment · {c.impact} · {c.relevance} relevance</p><p>{c.reason}</p>
   </div>)}
  </details>
  <h3 className="font-semibold">APX analysis · Potential gameplay implications</h3>
  {(Object.keys(labels) as (keyof typeof labels)[]).map(key=>{
   const rows=r.perspectives[key]
   if(!rows.length)return key==='competitive'?<p key={key}>No specific competitive implications were identified.</p>:null
   return <details key={key} open={!compact}><summary className="cursor-pointer">{labels[key]}</summary>
    {[...new Set(rows.map(v=>v.message))].map(message=><div key={message} className="mt-1 text-muted">{message}{rows.filter(v=>v.message===message).map(v=><Reference key={v.id} claim={r.claims[v.id]}/>)}</div>)}
   </details>
  })}
  {known.length>0&&<div>Known issues{known.map(c=><Reference key={c.id} claim={c}/>)}</div>}
  </>}
  <details open={depth==='Detailed'}><summary className="cursor-pointer">Verification and original source</summary>
   <div className="mt-2 space-y-1 text-muted">
    <p>{r.mode==='live'?'Provider-assisted ordering and review':'Deterministic checks only'} · Staff published · {r.version} · Revision {r.revision}</p>
    {depth==='Detailed'&&<RevisionHistory report={r}/>}
    <p>Processing started {date(r.processed)} · Checked {date(r.verified_at)}</p>
    <p>Based on the retrieved announcement. Effects on individual gameplay have not been measured. Tags and relevance are APX judgments.</p>
    {safeLink(r.url)&&<a href={safeLink(r.url)} target="_blank" rel="noopener noreferrer" className="text-accent-soft underline">Open original announcement</a>}
   </div>
  </details>
 </div>
}
export function PatchPanel({article,preference,track}:{article:Article;preference?:Effective;track?:()=>void}){
 const [open,toggle]=useState(false)
 const [report,set]=useState<Report|null>()
 const [failed,fail]=useState(false)
 useEffect(()=>{
  if(!open)return
  const controller=new AbortController()
  const reset=()=>{if(document.hidden){toggle(false);set(undefined)}}
  document.addEventListener('visibilitychange',reset)
  void (async()=>{
   try{
    const data=await intelligence.read('public','patch/'+article.id+'/'+article.revision,controller.signal,async signal=>{
     const reply=await supabase!.rpc('intel_patch_read',{article:article.id,rev:article.revision}).abortSignal(signal)
     if(reply.error)throw Error()
     return reply.data
    })
    if(controller.signal.aborted)return
    const r=data as Report|null
    set(r?.revision===article.revision&&r.url===article.url&&r.claims?.length&&r.claims.every((c,i)=>
     c.id===i&&c.citation?.quote===c.text&&c.citation.article===article.id&&c.citation.source===article.source_id&&
     c.citation.revision===article.revision&&c.citation.game===article.game_id&&c.citation.url===article.url&&
     c.citation.status===article.scope.status&&Array.isArray(c.citation.platforms))?r:null)
   }catch{if(!controller.signal.aborted)fail(true)}
  })()
  return ()=>{controller.abort();document.removeEventListener('visibilitychange',reset)}
 },[open,article.id,article.revision,article.url])
 return <div className="space-y-3"><AskEntry label="Explain this patch" seed={{game:article.game_id,focus:article.id,question:"Explain this patch"}}/>
  <button className={button} aria-expanded={open} onClick={()=>{set(undefined);fail(false);if(!open)track?.();toggle(!open)}}>{open?'Close analysis':'Patch intelligence'}</button>
  {open&&(failed?<p role="alert">Analysis unavailable. Reopen to retry.</p>:report?<Breakdown report={report} preference={preference} allowed={!!preference&&confirmed(article,preference)}/>:<p role="status" className="text-sm text-muted">{report===null?'No published analysis for this revision.':'Checking current revision…'}</p>)}
 </div>
}
type Job={id:string;article_id:string;revision:number;rules:string;status:string;reason:string|null;priority:number;attempts:number;published_at:string|null;report:Partial<Report>&{issues?:string[]}|null;intel_articles:{title:string;url:string}}
type Usage={provider:string;model:string;stage:string;reserved_usd:number;actual_tokens:number|null;token_limit:number;created:string}
type Audit={action:string;created:string;note:string;job:string}
function Evidence({id}:{id:string}){
 const [text,set]=useState('Loading evidence…')
 useEffect(()=>{
  const c=new AbortController()
  void supabase!.from('intel_patch_jobs').select('body').eq('id',id).abortSignal(c.signal).single().then(({error,data})=>{
   if(!c.signal.aborted)set(error?'Evidence unavailable':data.body||'Missing or oversized source')
  })
  return ()=>c.abort()
 },[id])
 return <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{text}</pre>
}
export function PatchAdmin(){
 const [jobs,list]=useState<Job[]>([]),[usage,record]=useState<Usage[]>([]),[audit,history]=useState<Audit[]>([])
 const [status,display]=useState('Loading queue…'),[page,go]=useState(0),[tick,refresh]=useState(0)
 const [busy,lock]=useState(false),[selected,select]=useState('')
 const [message,say]=useState(''),[note,annotate]=useState('')
 useEffect(()=>{
  const c=new AbortController(),db=supabase!
  list([]);select('');display('Loading queue…')
  void (async()=>{
   try{
    const [queue,budget,charges,log]=await Promise.all([
     db.from('intel_patch_jobs').select('id,article_id,revision,rules,status,reason,priority,attempts,published_at,report,intel_articles(title,url)').order('created',{ascending:false}).order('id').range(page*10,page*10+9).abortSignal(c.signal),
     db.from('intel_patch_policy').select('*').abortSignal(c.signal).single(),
     db.from('intel_patch_usage').select('*').order('created',{ascending:false}).limit(25).abortSignal(c.signal),
     db.from('intel_patch_audit').select('*').order('created',{ascending:false}).limit(25).abortSignal(c.signal)])
    if(c.signal.aborted)return
    if(queue.error||budget.error||charges.error||log.error)throw Error()
    const p=budget.data
    display((!p.enabled?'Processing off':p.live?'Live providers permitted':'Rules only')+' · Daily / monthly limits $'+p.day_usd+' / $'+p.month_usd+' · Daily requests '+p.day_requests+' · Daily tokens '+p.day_tokens)
    list(queue.data as unknown as Job[]);record(charges.data);history(log.data)
   }catch{if(!c.signal.aborted)display('Patch queue unavailable. Verify migration and permissions.')}
  })()
  return ()=>c.abort()
 },[page,tick])
 async function act(jid:string|null,operation:string){
  if(note.trim().length<5){say('Add a review note of at least five characters.');return}
  if(!window.confirm('Confirm '+operation+' for this patch?'))return
  lock(true)
  try{
   const {error}=await supabase!.rpc('intel_patch_admin',{jid,operation,commentary:note.slice(0,500)})
   if(error)throw Error()
   annotate('');say('Recorded '+operation);refresh(v=>v+1)
  }catch{say('Action failed. Check permissions and job state.')}
  finally{lock(false)}
 }
 return <div className={card+' space-y-3 p-4 text-sm'}>
  <h2 className="font-semibold">Patch processing queue</h2><p>{status}</p><p role="status">{message}</p>
  <div className="flex flex-wrap gap-2">
   <button className={button+' text-accent-soft'} disabled={busy} onClick={()=>{if(window.confirm('Disable processing and invalidate active jobs?'))void supabase!.rpc('intel_patch_admin',{jid:null,operation:'stop',commentary:'Emergency stop'}).then(({error})=>{say(error?'Stop failed':'Processing disabled');refresh(v=>v+1)})}}>Emergency stop</button>
   <button className={button} disabled={!page} onClick={()=>go(page-1)}>Previous jobs</button>
   <button className={button} disabled={jobs.length<10} onClick={()=>go(page+1)}>Next jobs</button>
  </div>
  <label className="block">Review note <input className="rounded border border-line bg-card p-2" maxLength={500} value={note} onChange={e=>annotate(e.target.value)}/></label>
  <details><summary className="cursor-pointer">Disputes and official corrections</summary>
   <form className="my-2 grid gap-2" onSubmit={async e=>{
    e.preventDefault()
    if(note.trim().length<5){say('Add a review note first.');return}
    const fields=new FormData(e.currentTarget)
    const replacement=String(fields.get('replacement')).trim()||null
    if(!window.confirm(replacement?'Retire original in favor of this correction?':'Mark this article disputed and remove it from the feed?'))return
    lock(true)
    try{
     const {error}=await supabase!.rpc('intel_resolve',{original:String(fields.get('original')).trim(),replacement,note})
     if(error)throw Error()
     say('Recorded decision and withdrew original.');annotate('');refresh(v=>v+1)
    }catch{say('Review failed. Check IDs, dates and official correction status.')}finally{lock(false)}
   }}>
    <label>Original article ID <input required name="original" className="rounded border border-line bg-card p-2"/></label>
    <label>Newer official correction ID (leave blank for dispute) <input name="replacement" className="rounded border border-line bg-card p-2"/></label>
    <button className={button} disabled={busy}>Review withdrawal</button>
   </form>
  </details>
  {!jobs.length&&<p>No jobs to display.</p>}
  {jobs.map(j=><details key={j.id} className="border-t border-line py-2">
   <summary className="cursor-pointer">{j.intel_articles?.title} · v{j.revision} · {j.status} {j.published_at?'· Published':''}</summary>
   <p className="break-all">Article ID · {j.article_id}</p><p>{j.rules} · Priority {j.priority} · Attempts {j.attempts} · {j.report?.mode} · {j.reason}</p>
   <button className={button} onClick={()=>select(selected===j.id?'':j.id)}>Inspect retrieved evidence</button>
   {selected===j.id&&<Evidence id={j.id}/>}
   {j.report&&<pre className="my-2 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(j.report,null,2)}</pre>}
   {j.status!=='superseded'&&<div className="flex flex-wrap gap-2">
    {(j.status==='verified'?[j.published_at?'withdraw':'publish','correct','reject']:['extracting','generating','verifying','pending'].includes(j.status)?['cancel']:['retry','reject']).map(op=>
     <button key={op} className={button} disabled={busy} onClick={()=>void act(j.id,op)}>{op==='correct'?'Withdraw and reprocess':op}</button>)}
   </div>}
  </details>)}
  <details><summary>Provider usage · latest 25 reservations</summary>{usage.map((v,i)=><p key={i}>{date(v.created)} · {v.provider} / {v.model} · {v.stage} · {v.actual_tokens??'Unknown'} of {v.token_limit} tokens · USD {v.reserved_usd} reserved</p>)}</details>
  <details><summary>Audit · latest 25 actions</summary>{audit.map((v,i)=><p key={i}>{date(v.created)} · {v.action} · {v.job} · {v.note}</p>)}</details>
 </div>
}
