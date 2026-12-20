import {available} from '../intel/release.ts'
import {Ecosystem} from './Ecosystem.tsx'
import type {Settings} from './personal.ts'
import {useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/supabase.ts'
import {card,secondaryButton as button} from '../styles/ui.ts'
import {safeLink,type Game} from './feed.ts'
import type {Defaults} from './personal.ts'
import type {Seed} from './AskEntry.tsx'
import {readAnswer,type Turn} from './askStream.ts'
import type {Answer,Fact} from '../../supabase/functions/ask-intel/engine.ts'
const db=supabase!
const field='rounded-lg border border-line bg-card px-3 py-2 text-sm'
const box=card+' space-y-3 p-4 text-sm'
type Thread={id:string;game:string;title:string}
function validTurn(t:Turn){
 const string=(s:unknown)=>typeof s==='string'
 const a=t?.answer
 return string(t?.question)&&string(t?.mode)&&string(a?.summary)&&Array.isArray(a?.notes)&&a.notes.every(string)&&
  Array.isArray(a?.facts)&&a.facts.length<=8&&a.facts.every(f=>f&&[f.text,f.source,f.location,f.quote,f.url,f.kind,f.status,f.retrieved,f.platform].every(string)&&
   [f.version,f.published,f.unit,f.analysis].every(v=>v==null||string(v))&&(f.number===undefined||Number.isFinite(f.number))&&safeLink(f.url)&&(!f.references||Array.isArray(f.references)&&f.references.every(r=>string(r?.location)&&string(r?.url)&&safeLink(r.url))))
}
function Inline({text}:{text:string}){
 return <>{text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((s,i)=>s.startsWith('**')?<strong key={i}>{s.slice(2,-2)}</strong>:s.startsWith('`')?<code key={i}>{s.slice(1,-1)}</code>:s)}</>
}
export function ResponseCard({a}:{a:Answer}){
 const [source,inspect]=useState<Fact>()
 const [copy,status]=useState('Copy response')
 const stats=a.facts.filter(f=>typeof f.number==='number')
 return <article className={box}>
 <h3 className="font-semibold">{a.summary}</h3>
 {a.facts.map((f,i)=><div key={i} className="space-y-1">
  <p className="text-xs text-muted">{f.kind} · {f.status} · {f.version??'Version unavailable'} · {f.platform||'Platform unavailable'}</p>
  <p><Inline text={f.text}/> <button className="text-accent-soft underline" onClick={()=>inspect(f)}>[{i+1}] {f.source}</button></p>
  {f.analysis&&<p>APX analysis · {f.analysis} <button className="underline" onClick={()=>inspect(f)}>[{i+1}]</button></p>}
 </div>)}
 {stats.length>0&&<div className="overflow-auto"><table className="w-full text-left"><thead><tr><th>Observation</th><th>Reported value</th></tr></thead><tbody>{stats.map((f,i)=><tr key={i}><td><button onClick={()=>inspect(f)}>{f.location.split(' · ').slice(1).join(' · ')}</button></td><td>{f.number} {f.unit} {f.unit==='%'&&<meter min={0} max={100} value={f.number} aria-label={f.text}/>}</td></tr>)}</tbody></table></div>}
 {a.facts.some(f=>f.kind==='Official')&&<details><summary>Related official articles</summary>
 {[...new Map(a.facts.filter(f=>f.kind==='Official'&&safeLink(f.url)).map(f=>[f.url,f])).values()].map(f=><a key={f.url} className="block underline" href={safeLink(f.url)} target="_blank" rel="noopener noreferrer">{f.source} · {f.published??f.location}</a>)}</details>}
 {a.notes.map((n,i)=><p className="text-muted" key={i}>{n}</p>)}
 {source&&<aside className="space-y-2 rounded-xl border border-line p-3 [overflow-wrap:anywhere]">
 <button className={button} onClick={()=>inspect(undefined)}>Close evidence</button>
 <p>{source.source} · {source.location} · {source.status}</p>
 <blockquote className="whitespace-pre-wrap">{source.quote}</blockquote>
 {source.references?.map(r=>safeLink(r.url)&&<a className="block underline" key={r.location} href={safeLink(r.url)} target="_blank" rel="noopener noreferrer">{r.location}</a>)}
 <p>Published {source.published??'unavailable'} · Retrieved {source.retrieved}</p>
 {safeLink(source.url)&&<a className="underline" href={safeLink(source.url)} rel="noopener noreferrer" target="_blank">Open original source</a>}
 </aside>}
 <button className={button} onClick={async()=>{try{
 await navigator.clipboard.writeText([a.summary,...a.facts.map((f,i)=>[f.status,f.text,f.analysis,'['+(i+1)+'] '+f.source+' '+f.url,f.location].filter(Boolean).join(' · ')),...a.notes].join('\n'));status('Copied')
 }catch{status('Copy unavailable')}}}>{copy}</button>
 </article>
}
function Controls(){
 const [report,set]=useState<object[]>([]),[message,say]=useState(''),[reload,refresh]=useState(0)
 const [rows,show]=useState<Record<string,string|number|boolean>[]>([])
 useEffect(()=>{
  const c=new AbortController()
  Promise.all([db.from('ask_config').select('*').abortSignal(c.signal).single().throwOnError(),db.from('ask_modes').select('*').abortSignal(c.signal).throwOnError(),db.rpc('ask_report').abortSignal(c.signal).throwOnError()]).then(([a,b,r])=>{
   if(!c.signal.aborted){show([a.data,...b.data]);set(r.data)}
  }).catch(()=>{if(!c.signal.aborted)say('Controls unavailable.')})
  return ()=>c.abort()
 },[reload])
 return <section className={box}><h2>Ask Intel · simulation only</h2><p>Uncheck the enabled box and save to stop requests. Price is estimated per million units. No billed usage. Blank USD or model-specific daily caps use the base unit limits. Mode request limits apply daily.</p>
 {rows.map((row,i)=><form key={i+'-'+reload} className="flex flex-wrap items-end gap-2" onSubmit={async e=>{
  e.preventDefault()
  const data=new FormData(e.currentTarget)
  const values=Object.fromEntries([...data].map(([k,v])=>[k,k==='model'?String(v):v===''?null:Number(v)]))
  const q=i?db.from('ask_modes').update(values).eq('mode',row.mode):db.from('ask_config').update({...values,enabled:data.has('enabled')}).eq('singleton',true)
  const {error}=await q.select().single()
  say(error?'Update rejected.':'Saved.');refresh(v=>v+1)
 }}>
 <strong>{row.mode??row.provider}</strong>
 {Object.entries(row).filter(([k])=>!['singleton','mode','provider'].includes(k)).map(([k,v])=><label className="grid" key={k}>{k==='research_requests'?'Mode requests':k}
 {k==='model'?<select name={k} defaultValue={String(v)} className={field}><option>selector</option><option>compact</option></select>:typeof v==='boolean'?<input type="checkbox" name={k} defaultChecked={v}/>:<input name={k} type="number" required={v!=null&&!k.endsWith('_usd')&&!k.endsWith('_daily')} step="any" defaultValue={v??''} className={field+' w-28'}/>}</label>)}
 <button className={button}>Save</button></form>)}
 <p role="status">{message}</p><button className={button} onClick={()=>refresh(v=>v+1)}>Refresh monthly usage</button>
 <pre className="max-h-64 overflow-auto">{JSON.stringify(report,null,2)}</pre></section>
}
export default function AskIntel(props:{uid:string;games:Game[];following:string[];seed?:Seed;defaults?:Defaults;settings?:Settings;admin?:boolean}){
 const [local,view]=useState(false)
 if(props.admin)return <Controls/>
 return <div className="space-y-3"><div className="flex gap-3"><button className={button} aria-pressed={!local} onClick={()=>view(false)}>Intel chat</button><button disabled={!available('ecosystem')} className={button} aria-pressed={local} onClick={()=>view(true)}>Private context</button></div>
 <p>Private context reads approved records locally. Chat sends questions to the APX service. Avoid private details. Temporary chats skip saved history. Usage records may remain. External AI is unavailable.</p>
 {local&&available('ecosystem')?<Ecosystem catalog={props}/>:<Chat {...props}/>}</div>
}
function Chat({games,following,seed,uid,defaults}:{defaults?:Defaults;uid:string;games:Game[];following:string[];seed?:Seed}){
 const [game,select]=useState(seed?.game??''),[mode,choose]=useState('Quick'),[question,type]=useState(seed?.question??'')
 const [threads,list]=useState<Thread[]>([]),[thread,open]=useState<Thread>(),[turns,set]=useState<Turn[]>([])
 const [temp,temporary]=useState(false),[settings,prefs]=useState({days:30,personal:true}),[ready,enable]=useState(false)
 const [busy,lock]=useState(false),[current,stream]=useState<Turn>(),[error,fail]=useState(''),[search,query]=useState('')
 const [page,go]=useState(0),[revision,refresh]=useState(0)
 const task=useRef<AbortController|null>(null),focus=useRef(seed?.focus),resume=useRef(seed?.resume)
 const change=()=>refresh(x=>x+1)
 function reset(temporaryMode=false){
  open(undefined);set([]);stream(undefined);temporary(temporaryMode);type('');fail('');focus.current=undefined
 }
 async function read(t:Thread){
  lock(true)
  try{
   const {data}=await db.from('ask_threads').select('turns').eq('id',t.id).single().throwOnError()
   if(!Array.isArray(data.turns)||data.turns.some((t:Turn)=>!validTurn(t)))throw Error('Unreadable history')
   reset();select(t.game);open(t);set(data.turns)
  }catch{fail('Conversation unavailable.')}finally{lock(false)}
 }
 useEffect(()=>()=>task.current?.abort(),[])
 useEffect(()=>{
  const c=new AbortController()
  const signal=c.signal
  const timer=setTimeout(()=>void (async()=>{
   await db.rpc('ask_prune').abortSignal(signal).throwOnError()
   const {data:s}=await db.from('ask_preferences').select('days,personal').abortSignal(signal).maybeSingle().throwOnError()
   const {data}=await db.rpc('ask_search',{term:search,pg:page}).abortSignal(signal).throwOnError()
   if(signal.aborted)return
   if(s)prefs(s)
   if(!seed?.game&&s?.personal!==false&&following.length===1&&!ready)select(following[0])
   list(data);enable(true)
   if(resume.current){resume.current=false;const t=data.find((x:Thread)=>!seed?.game||x.game===seed.game);if(t)void read(t)}
  })().catch(()=>{if(!signal.aborted)fail('History unavailable. Check the Ask Intel migration or use temporary mode.')}),200)
  return ()=>{clearTimeout(timer);c.abort()}
 },[search,page,revision,seed])
 async function update(next:typeof settings){
  const {error}=await db.from('ask_preferences').upsert({owner:uid,...next})
  if(error)fail('Preference update failed.');else{prefs(next);change()}
 }
 async function manage(action:string){
  const q=db.from('ask_threads')
  if(action==='rename'&&thread){
   const title=window.prompt('Conversation title',thread.title)?.trim().slice(0,100)
   if(!title)return
   const {error}=await q.update({title}).eq('id',thread.id).select().single()
   if(error){fail('Rename failed.');return}
   open({...thread,title})
  }else{
   if(!window.confirm(action==='clear'?'Delete all saved Ask Intel conversations?':'Delete this conversation?'))return
   const del=q.delete().eq('owner',uid)
   const {error}=await (action==='clear'?del:del.eq('id',thread!.id))
   if(error){fail('Delete failed.');return}
   reset();go(0)
  }
  change()
 }
 async function send(text:string,selectedMode=mode){
  if(busy||!game||!text.trim()||(!ready&&!temp))return
  const c=new AbortController();task.current=c
  const timer=setTimeout(()=>c.abort(),30000)
  lock(true);fail('');stream(undefined)
  const next={question:text.trim(),mode:selectedMode}
  try{
   const {data:{session}}=await db.auth.getSession()
   if(!session||session.user.id!==uid)throw Error('Sign in again.')
   const response=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/ask-intel',{method:'POST',redirect:'error',signal:c.signal,
    headers:{Authorization:'Bearer '+session.access_token,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({...next,rid:crypto.randomUUID(),game,focus:focus.current,personal:settings.personal,defaults:settings.personal?defaults:undefined,previous:turns.slice(-6).map(t=>t.question)})})
   if(!response.ok||!response.body)throw Error(response.status===429?'Request limit reached or service paused.':'Ask Intel unavailable. Check the server function.')
   const answer=await readAnswer(response.body,c.signal,a=>stream({...next,answer:a}))
   c.signal.throwIfAborted()
   const history=[...turns,{...next,answer}]
   set(history);stream(undefined);type('');focus.current=undefined
   if(!temp){
    const q=db.from('ask_threads')
    const op=thread?q.update({turns:history}).eq('id',thread.id):q.insert({game,title:text.trim().slice(0,70),turns:history,owner:uid})
    const {data,error}=await op.select('id,title,game').abortSignal(c.signal).single()
    if(error){fail('Reply shown but history could not be saved. Start a new conversation if full.');return}
    open(data);change()
   }
  }catch(e){fail(c.signal.aborted?'Stopped or timed out. Retry when ready.':e instanceof Error?e.message:'Try again.');stream(undefined);type(text)}
  finally{clearTimeout(timer);task.current=null;lock(false)}
 }
 const full=turns.length>=40
 return <section className="grid gap-4 lg:grid-cols-[235px_minmax(0,1fr)]">
 <fieldset disabled={busy} className={box+' min-w-0'}>
 <h3 className="ed-kicker">Conversation history</h3>
  <button className={button} onClick={()=>reset()}>New conversation</button>
 <label className="block"><input type="checkbox" checked={temp} onChange={e=>reset(e.target.checked)}/> Temporary · no saved turns</label>
 <label className="block"><input type="checkbox" checked={settings.personal} onChange={e=>update({...settings,personal:e.target.checked})}/> Personalize replies</label>
 <label>Keep inactive chats <select className={field} value={settings.days} onChange={e=>update({...settings,days:Number(e.target.value)})}>{[1,7,30,90,365].map(d=><option key={d} value={d}>{d} days</option>)}</select></label>
 <input className={field+' w-full'} placeholder="Search conversations" aria-label="Search conversations" value={search} maxLength={80} onChange={e=>{query(e.target.value);go(0)}}/>
 {threads.map(t=><button key={t.id} className="block w-full truncate text-left hover:text-accent-soft" aria-pressed={thread?.id===t.id} onClick={()=>read(t)}>{t.title}</button>)}
 <button disabled={!page} onClick={()=>go(page-1)}>Previous</button> · <button disabled={threads.length<20} onClick={()=>go(page+1)}>Next</button>
 <button className={button} onClick={()=>manage('clear')}>Clear history</button>
 </fieldset>
 <div className="min-w-0 space-y-4">
 <header className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold">{thread?.title??'Ask Intel'}</h2>
 {thread&&<><button disabled={busy} onClick={()=>manage('rename')}>Rename</button><button disabled={busy} onClick={()=>manage('delete')}>Delete</button></>}
 <select aria-label="Game" className={field} disabled={busy||!!turns.length} value={game} onChange={e=>{select(e.target.value);focus.current=undefined}}><option value="">Select game</option>{games.map(g=><option key={g.id} value={g.id}>{g.title}{settings.personal&&following.includes(g.id)?' · followed':''}</option>)}</select>
 </header>
 <p className="text-sm text-muted">Intel chat sends questions to the APX server. Use Private context for device records. Simulated provider · Read-only evidence. Saved answers reflect the records available at the time.</p>
 {!turns.length&&<div className="flex flex-wrap gap-2">{['Explain latest update','Upcoming matches','Compare pick rates'].map(q=><button key={q} className={button} disabled={busy} onClick={()=>type(q)}>{q}</button>)}</div>}
 <div aria-live="polite" className="space-y-3">{[...turns,...current?[current]:[]].map((t,i)=><div key={(thread?.id??'draft')+i} className="space-y-2">
 <p className="ml-auto max-w-[85%] rounded-xl bg-accent/10 p-3 [overflow-wrap:anywhere]">{t.question} · {t.mode}</p><ResponseCard a={t.answer}/></div>)}</div>
 {error&&<p role="alert">{error} <button onClick={change}>Refresh history</button></p>}
 {full?<p>Start a new conversation to continue.</p>:<form className={box} onSubmit={e=>{e.preventDefault();void send(question)}}>
 <textarea className={field+' w-full'} aria-label="Question" maxLength={1000} value={question} disabled={busy} placeholder="Ask about a patch, character or tournament…" onChange={e=>type(e.target.value)}/>
 <div className="flex flex-wrap gap-2">{['Quick','Detailed','Research'].map(m=><button className={button} type="button" disabled={busy} aria-pressed={mode===m} key={m} onClick={()=>choose(m)}>{m}</button>)}
 {busy?<button type="button" className={button} onClick={()=>task.current?.abort()}>Stop generation</button>:<>
 <button className={button} disabled={!game||!question.trim()||!ready&&!temp}>Send</button>
 {turns.length>0&&<button className={button} type="button" onClick={()=>send(turns.at(-1)!.question,turns.at(-1)!.mode)}>Retry last</button>}</>}</div>
 </form>}
 </div></section>
}
