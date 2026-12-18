import {available} from './release.ts'
import {useEffect,useRef,useState} from 'react'
import {Link,useInRouterContext} from 'react-router-dom'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {card,secondaryButton as button} from '../styles/ui.ts'
import {safeLink} from './feed.ts'
import {readers,type Catalog} from './ecosystemReaders.ts'
import {modules,registry,joinRows,explain,widgetOrder,widgets,selected,allowed,forget,gather,type Evidence,type Grants,type Module,type Scope} from './ecosystem.ts'
const field='rounded-lg border border-line bg-card px-3 py-2 text-sm'
const box=card+' space-y-3 p-4 text-sm'
const next:Record<Module,string>={'My Rig':'Review Frame Guard or run a controlled Lab comparison',Studio:'Inspect recording markers','Gameplay Analysis':'Check analysis history','Game Library':'Review game preferences',Teams:'Review your calendar',Progression:'Review milestones',Intel:'Inspect verified articles'}
function Jump({source}:{source:Module}){
 const routed=useInRouterContext()
 return routed?<Link to={registry[source].route} className="text-accent-soft underline">{next[source]}</Link>:<span>{next[source]}</span>
}
export function EcosystemWidget({rows,kind,question='',size='standard'}:{rows:Evidence[];kind:string;question?:string;size?:'compact'|'standard'|'expanded'}){
 if(!available('ecosystem'))return null
 const selectedRows=rows.slice(0,{compact:1,standard:4,expanded:84}[size])
 return <section className={box}>
 <h3 className="text-lg font-semibold">{kind}</h3>
 {!rows.length&&<p>No authorized evidence supplied.</p>}
 {rows.length>0&&<div><strong>APX interpretation · local rules</strong>{explain(kind,question,selectedRows).map(n=><p key={n}>{n}</p>)}</div>}
 {selectedRows.map((r,i)=><article key={i} className="space-y-1 border-t border-line pt-3">
 <h4 className="font-semibold">{r.module} · {r.kind} [{i+1}]</h4>
 <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.text}</p>
 <p className="text-xs text-muted">{new Date(r.at).toLocaleString()} · {r.limit}</p>
 {r.url&&safeLink(r.url)&&<a className="underline" href={safeLink(r.url)} target="_blank" rel="noopener noreferrer">Original publication</a>}
 <div><Jump source={r.module}/></div>
 </article>)}
 {rows.length>selectedRows.length&&<p>{rows.length-selectedRows.length} more records in expanded view.</p>}
 </section>
}
function remembered(uid:string):Grants{
 try{
  const value=JSON.parse(localStorage.getItem('apx.ask.scopes.'+uid)??'[]')
  return Object.fromEntries(modules.filter(m=>Array.isArray(value)&&value.includes(m)).map(m=>[m,{owner:uid,scope:'Persistent',thread:'',request:''}]))
 }catch{return {}}
}
export function Ecosystem({catalog:c}:{catalog:Catalog}){
 const {uid}=c,policy=useResourcePolicy()
 const [grants,set]=useState<Grants>(()=>remembered(uid)),[thread,conversation]=useState(()=>crypto.randomUUID()),[request,rotate]=useState(()=>crypto.randomUUID())
 const [game,select]=useState(''),[team,name]=useState(''),[ids,pick]=useState<string[]>([]),[linked,link]=useState(false)
 const [kind,choose]=useState(widgets[0]),[question,type]=useState(''),[rows,show]=useState<Evidence[]>([]),[message,say]=useState(''),[busy,lock]=useState(false)
 const [transcript,append]=useState<string[]>([])
 const controller=useRef<AbortController|null>(null)
 const access=(m:Module)=>allowed(grants[m],uid,thread,request)
 const items=selected(uid).filter(i=>access(i.module))
 const active=modules.filter(access)
 const paused=policy.game||!policy.optional
 function clear(){
  if(controller.current)rotate(crypto.randomUUID())
  controller.current?.abort();controller.current=null;lock(false);show([]);say('');append([])
 }
 useEffect(()=>{
  const hide=()=>{if(document.hidden||getWorkspaceActivity().length)clear()}
  const sync=(e:StorageEvent)=>{if(e.key===null||e.key==='apx.ask.scopes.'+uid){clear();set(remembered(uid));pick([]);link(false)}}
  const unsubscribe=subscribeWorkspaceActivity(hide)
  window.addEventListener('storage',sync);document.addEventListener('visibilitychange',hide)
  return ()=>{controller.current?.abort();unsubscribe();window.removeEventListener('storage',sync);document.removeEventListener('visibilitychange',hide)}
 },[uid])
 useEffect(()=>{if(paused)clear()},[paused])
 useEffect(()=>{
  if(!rows.length)return
  const t=setTimeout(clear,5*60000)
  return ()=>clearTimeout(t)
 },[rows])
 function change(m:Module,scope:Scope){
  clear();link(false)
  const g={...grants,[m]:{scope,owner:uid,thread,request}}
  if(scope==='Disabled'){
   forget(uid,m);delete g[m]
   if(m==='Teams')name('')
  }
  try{localStorage.setItem('apx.ask.scopes.'+uid,JSON.stringify(modules.filter(k=>g[k]?.scope==='Persistent')))}
  catch{say('Storage unavailable. Changes apply to this view only.')}
  set(g)
 }
 function reset(){
  clear();conversation(crypto.randomUUID());rotate(crypto.randomUUID());pick([]);link(false);type('');select('');name('');set(remembered(uid))
 }
 async function review(){
  if(!active.length||busy)return
  if(items.filter(i=>ids.includes(i.id)).length>6){say('Select up to six records.');return}
  if(paused||document.hidden||getWorkspaceActivity().length){say('Review paused during protected activity.');return}
  const task=new AbortController();controller.current=task
  const timer=setTimeout(()=>task.abort(),12000)
  lock(true);show([]);say('')
  const prompt=question.trim()||kind
  const selection={game,team,ids,linked,question:prompt}
  try{
   const data=await gather({owner:uid,thread,request,grants,question:prompt,signal:task.signal},readers(c,selection),()=>controller.current===task&&!document.hidden&&!getWorkspaceActivity().length)
   if(task.signal.aborted||controller.current!==task)return
   if(!/today/i.test(prompt)&&access('My Rig')&&access('Studio'))data.push(...joinRows(selected(uid),selection))
   show(data)
   append(old=>[...old,prompt+' · '+active.join(', ')].slice(-5))
   say('Local summary · '+active.join(', ')+'. Each source stands alone unless explicitly linked.')
  }catch{if(controller.current===task)say(task.signal.aborted?'Review stopped.':'Read-only review unavailable. No actions or private messages are supported.')}
  finally{
   clearTimeout(timer)
   if(controller.current===task){
    controller.current=null;lock(false);rotate(crypto.randomUUID())
    for(const m of active)if(grants[m]?.scope==='Once')forget(uid,m)
    link(false)
   }
  }
 }
 const count=(kind:string)=>items.filter(i=>ids.includes(i.id)&&i.card.kind===kind).length
 const canLink=count('Performance Receipt')===1&&count('Recording metadata')===1
 return <section className={box}>
 <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold">Private context · read only</h2><button className={button} onClick={reset}>New private conversation</button></div>
 <p>Local review only. Questions, snapshots and answers stay on this device, outside cloud chat history. Account lookups go to APX under your existing permissions. Nothing is sent to an AI provider.</p>
 <p>Conversation access ends on leaving this view. Persistent access is for this account on this device. Selected records expire after 30 minutes. Revoking clears the view and that source’s selections.</p>
 <div className="grid gap-3 md:grid-cols-2">
 {modules.map(m=><div className="rounded-lg border border-line p-3" key={m}>
 <label className="flex flex-wrap items-center justify-between gap-2">{m}
 <select className={field} aria-label={m+' access'} value={access(m)?grants[m]?.scope:'Disabled'} onChange={e=>change(m,e.target.value as Scope)}>
 <option value="Disabled">Disabled</option><option value="Once">This request</option><option value="Conversation">This conversation</option><option value="Persistent">Persistent read-only</option>
 </select></label>
 <p className="text-xs text-muted">{registry[m].query} · {registry[m].limit}</p>
 <details><summary>Access details</summary>{registry[m].owner} · {registry[m].resource} · {registry[m].fresh}<div><Jump source={m}/></div></details>
 {(access(m)||rows.some(r=>r.module===m))&&<button className="underline" onClick={()=>change(m,'Disabled')}>Revoke {m}</button>}
 </div>)}
 </div>
 <fieldset className="space-y-3" disabled={busy}>
 {(access('Intel')||access('Game Library'))&&<label>Catalog game <select className={field} value={game} onChange={e=>{clear();select(e.target.value)}}><option value="">Select game</option>{c.games.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>}
 {access('Teams')&&<label>Exact team name <input className={field} value={team} maxLength={80} onChange={e=>{clear();name(e.target.value)}}/></label>}
 {(access('My Rig')||access('Studio'))&&<p>Use “Select for Ask Intel” on records you own in Rig or Studio. Check individual records here to include them. Compare exactly two receipts.</p>}
 {items.map(i=><label key={i.id} className="block"><input type="checkbox" checked={ids.includes(i.id)} onChange={e=>{clear();link(false);pick(e.target.checked?[...ids,i.id]:ids.filter(k=>k!==i.id))}}/> {i.module} · {i.card.kind} · {i.card.lines[0]} · {new Date(i.card.at).toLocaleString()}</label>)}
 {canLink&&<label><input type="checkbox" checked={linked} onChange={e=>{clear();link(e.target.checked)}}/> I associate this recording with this receipt for this review only</label>}
 <div className="flex flex-wrap gap-2">{widgetOrder(c.settings?.styles??c.defaults?.styles??[]).map(i=><button className={button} aria-pressed={kind===widgets[i]} onClick={()=>{show([]);choose(widgets[i]);type('')}} key={i}>{widgets[i]}</button>)}</div>
 <input aria-label="Private question" className={field+' w-full'} maxLength={500} placeholder="Ask about selected evidence, or leave blank for a summary" value={question} onChange={e=>{show([]);type(e.target.value)}}/>
 <p>Only local summaries are generated. Team membership, progression and public updates require account access. The selected game filters catalog and Intel records only.</p>
 <p>Next review · {active.join(', ')||'No sources selected'}</p>
 <button disabled={!active.length||paused} className={button} onClick={review}>Review selected sources</button>
 </fieldset>
 {busy&&<button onClick={clear}>Cancel review</button>}
 <p role="status">{paused?'Paused by resource policy':message}</p>
 {transcript.map((line,i)=><p key={i} className="text-muted">{line}</p>)}
 {rows.length>0&&<EcosystemWidget rows={rows} question={question} kind={kind} size="expanded"/>}
 </section>
}
