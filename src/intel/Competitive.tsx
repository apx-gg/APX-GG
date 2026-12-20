import {available} from '../intel/release.ts'
import {intelligence,suspended,windowOpen} from './operations.ts'
import {useState,useEffect} from 'react'
import {supabase} from '../lib/supabase.ts'
import {useAppState} from '../context/AppState.tsx'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {desktopRecorder} from '../studio/desktopRecorder.ts'
import {getWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {card,secondaryButton as button} from '../styles/ui.ts'
import {effective,type Defaults,type Settings} from './personal.ts'
import {observations,type Observation} from './meta.ts'
import type {Game} from './feed.ts'
import {sections,empty,notice,hiddenResult,followable,followed,categories,checkEntry,priority,chronological,fresh,type Authority,type RecordRow,type Pref} from './competitive.ts'
import {Evidence,Professional} from './CompetitionViews.tsx'
const db=supabase!
const field='rounded-lg border border-line bg-card px-3 py-2 text-sm'
const box=card+' p-4 space-y-3 text-sm'
type Model={sources:Authority[];rows:RecordRow[];log:string[];stats:Observation[];prefs:Pref}
async function load(game:string,page:number,admin:boolean,focus:string,signal:AbortSignal){
 const sources:Authority[]=(await db.from('comp_sources').select('*').eq('game',game).limit(10).abortSignal(signal).throwOnError()).data
 const prefs=(await db.from('comp_prefs').select('follows,alerts,spoilers').eq('game',game).abortSignal(signal).maybeSingle().throwOnError()).data??empty
 let q=db.from('comp_records').select('*').eq('game',game)
 if(!admin&&!focus)q=q.eq('state','approved')
 if(focus)q=q.or('key.eq.'+focus+',doc->refs.cs.'+JSON.stringify([focus]))
 const rows:RecordRow[]=(await q.order('received',{ascending:false}).order('id').range(page*30,page*30+29).abortSignal(signal).throwOnError()).data
 const log:string[]=[],stats:Observation[]=[]
 if(admin&&sources.length){
  const logs=await db.from('comp_log').select('*').in('source',sources.map(s=>s.id)).order('created',{ascending:false}).limit(30).abortSignal(signal).throwOnError()
  for(const l of logs.data)log.push([l.created,l.source,l.action,l.record,l.note].join(' · '))
 }
 const ids=rows.flatMap(r=>r.doc.meta&&r.state==='approved'?[r.doc.meta]:[]).slice(0,6)
 if(ids.length&&!admin){
  const ms=await db.from('meta_sources').select('id,game,owner,url,methodology,rights,official,hours,enabled,last_good,failure').eq('game',game).limit(10).abortSignal(signal).throwOnError()
  const batches=await db.from('meta_batches').select('*').eq('state','approved').in('id',ids).limit(6).abortSignal(signal).throwOnError()
  for(const b of batches.data){
   const source=ms.data.find(s=>s.id===b.source)
   if(source)stats.push(...observations(source,b))
  }
 }
 return {sources,rows,log,stats,prefs} as Model
}
export default function Competitive({games,p,defaults,following,admin=false,uid,initialGame}:{initialGame?:string;uid?:string;games:Game[];p:Settings;defaults:Defaults;following:string[];admin?:boolean}){
 const [game,select]=useState(games.find(g=>g.id===initialGame)?.id??following[0]??games[0]?.id??''),[section,tab]=useState('Overview'),[page,go]=useState(0),[rev,bump]=useState(0)
 const [model,set]=useState<Model>(),[error,fail]=useState(''),[busy,lock]=useState(false),[note,write]=useState('')
 const [focus,inspect]=useState(''),[search,query]=useState(''),[region,area]=useState(''),[event,tournament]=useState(''),[only,toggle]=useState(false)
 const [visible,show]=useState(!document.hidden),[messages,say]=useState<string[]>([])
 const policy=useResourcePolicy(),{notificationsEnabled}=useAppState()
 const paused=!visible||suspended(policy)
 useEffect(()=>{const sync=()=>show(!document.hidden);document.addEventListener('visibilitychange',sync);return ()=>document.removeEventListener('visibilitychange',sync)},[])
 useEffect(()=>{
  if(paused)return
  const c=new AbortController()
  set(undefined);fail('');say([])
  const request=(signal:AbortSignal)=>load(game,page,admin,focus,signal)
  void (admin||!uid||rev?request(c.signal):intelligence.read('competition/'+uid,JSON.stringify([game,page,focus]),c.signal,request)).then(v=>{if(!c.signal.aborted)set(v)}).catch(()=>{if(!c.signal.aborted)fail('Competitive data unavailable. Check connection and database setup.')})
  return ()=>c.abort()
 },[game,page,admin,focus,rev,games,paused])
 const prefs=model?.prefs??empty
 const profile=effective(p,defaults,game)
 function valid(r:RecordRow){
  try{checkEntry(r.doc,model!.sources.find(s=>s.id===r.source)!);return true}catch{return false}
 }
 useEffect(()=>{
  if(!available('notifications')||!windowOpen(p)||!model||admin||focus||page||paused||!notificationsEnabled||!prefs.alerts.length||p.delivery!=='In Intel with reminder'||!['All followed game updates','Competitive announcements'].includes(p.mode))return
  const c=new AbortController()
  void (async()=>{
   const {policy:o}=await desktopBridge.overlay.getSettings()
   if(o.dnd==='on'&&(o.until===null||o.until>Date.now()))return
   let count=0
   for(const r of model.rows){
    if(c.signal.aborted||document.hidden||desktopRecorder.getRecordingState()!=='idle'||getWorkspaceActivity().length||count>=5)return
    if(r.state!=='approved'||!valid(r)||!fresh(model.sources.find(s=>s.id===r.source)!))continue
    const category=notice(r.doc,prefs)
    if(!category)continue
    count++
    const a=await db.rpc('comp_notice',{r:r.id,c:category}).abortSignal(c.signal)
    if(a.data&&!c.signal.aborted)say(old=>[...old,category+' · '+(prefs.spoilers?'Followed competition':r.doc.name)+(category==='Upcoming'?' · '+new Date(r.doc.start!).toLocaleString():'')])
   }
  })().catch(()=>{})
  return ()=>c.abort()
 },[model,admin,focus,page,paused,notificationsEnabled,p,prefs])
 async function save(next:Pref){
  lock(true)
  try{
   await db.from('comp_prefs').upsert({game,...next},{onConflict:'user_id,game'}).throwOnError()
   intelligence.clear();set(old=>old&&{...old,prefs:next});fail('')
  }catch{fail('Unable to save preferences. Try again.')}finally{lock(false)}
 }
 async function review(s:Authority,decision:string,r:string|null=null){
  if(note.trim().length<10){fail('Document source rights, identities and each claim before review.');return}
  const h=decision==='interval'?Number(window.prompt('Refresh interval in hours (6–720)',String(s.hours))):s.hours
  if(!window.confirm('Confirm '+decision+' for '+s.owner+'?'))return
  lock(true)
  try{
   await db.rpc('comp_review',{src:s.id,r,decision,note,h}).throwOnError()
   bump(x=>x+1);write('')
  }catch{fail('Review rejected. Check authority, revision identity and permissions.')}finally{lock(false)}
 }
 function follow(k:string){
  const yes=prefs.follows.includes(k)
  return <button className={button} disabled={busy} aria-pressed={yes} onClick={()=>save({...prefs,follows:yes?prefs.follows.filter(x=>x!==k):[...prefs.follows,k]})}>{yes?'Unfollow':'Follow'} {k}</button>
 }
 function reset(k=''){inspect(k);go(0);query('');area('');tournament('');toggle(false)}
 const rows=model?.rows??[]
 const safe=rows.filter(valid)
 const list=(admin?rows:safe).filter(({doc:d})=>{
  if(region&&region!==d.region||event&&event!==d.tournament||only&&!d.refs.some(x=>x.startsWith('team:')&&prefs.follows.includes(x)))return false
  if(search&&(hiddenResult(d,prefs)&&!admin||![d.name,d.kind,d.tournament,d.region,d.details].join(' ').toLowerCase().includes(search.toLowerCase())))return false
  if(admin||focus)return true
  return [true,['Tournament','Stage','Match','Announcement'].includes(d.kind),d.kind==='Match',d.kind==='Team',d.kind==='Player',d.kind==='Standing',['Rule','Roster','Announcement'].includes(d.kind),followed(d,prefs)||prefs.follows.includes('game')][sections.indexOf(section)]
 })
 if(section==='Schedule')list.sort((a,b)=>chronological(a.doc,b.doc))
 if(section==='Overview'&&!admin&&!focus)list.sort((a,b)=>priority(b.doc,prefs,profile.styles,following.includes(game))-priority(a.doc,prefs,profile.styles,following.includes(game)))
 return <section className="space-y-4">
 <header className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold">Competitive {admin?'review':'Intelligence'}</h2>
 <select className={field} disabled={busy} aria-label="Competitive game" value={game} onChange={e=>{select(e.target.value);reset();write('')}}>{games.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
 <button className={button} onClick={()=>bump(x=>x+1)}>Refresh</button></header>
 {!admin&&<nav className="flex flex-wrap gap-2">{sections.map(s=><button className={button+(section===s?' border-accent bg-accent/15':'')} aria-pressed={s===section} key={s} onClick={()=>{tab(s);reset()}}>{s}</button>)}</nav>}
 {error&&<p role="alert">{error}</p>}
 {paused?<p>Competitive refresh paused by resource settings or gameplay.</p>:!model?!error&&<p role="status">Loading competition sources…</p>:<>
 {messages.map((m,i)=><p role="status" key={i}>{m}</p>)}
 {admin&&<label>Review note <input className={field} value={note} maxLength={500} onChange={e=>write(e.target.value)}/></label>}
 <details className={box} open={admin}><summary>Sources · {model.sources.length} registered · Live scores unavailable</summary>
 {!model.sources.length&&<p>Unsupported game. No approved provider.</p>}
 {model.sources.map(s=><div key={s.id}><a href={s.url} className="underline" target="_blank" rel="noopener noreferrer">{s.owner}</a> · {!s.enabled?'Disabled':s.failed?'Failed':fresh(s)?'Fresh':'Stale or awaiting data'} · {s.hours} h · Last success {s.success??'unavailable'}<p>{s.rights}</p>
 {admin&&[s.enabled?'disable':'enable','interval'].map(a=><button className={button} key={a} disabled={busy} onClick={()=>review(s,a)}>{a}</button>)}</div>)}
 {model.log.map((l,i)=><p key={i}>{l}</p>)}</details>
 {!admin&&section==='Following'&&<div className={box}>{follow('game')}{prefs.follows.filter(x=>x!=='game').map(k=><span key={k}>{follow(k)}</span>)}
 <p>Optional in-view reminders require Intel reminders and All followed game updates or Competitive announcements.</p>
 {categories.map(c=><label key={c} className="mr-3"><input type="checkbox" checked={prefs.alerts.includes(c)} disabled={busy} onChange={e=>save({...prefs,alerts:e.target.checked?[...prefs.alerts,c]:prefs.alerts.filter(a=>a!==c)})}/> {c}</label>)}</div>}
 <div className="flex flex-wrap items-center gap-2 text-sm">
 <input className={field} placeholder="Search this page" aria-label="Search this page" value={search} onChange={e=>query(e.target.value)}/>
 {(['region','tournament'] as const).map(k=><select key={k} aria-label={k} className={field} value={k==='region'?region:event} onChange={e=>(k==='region'?area:tournament)(e.target.value)}><option value="">All {k}s</option>{[...new Set(safe.map(r=>r.doc[k]).filter(Boolean))].map(x=><option key={x}>{x}</option>)}</select>)}
 <label><input type="checkbox" checked={only} onChange={()=>toggle(!only)}/> Followed teams</label>
 {!admin&&<label><input type="checkbox" disabled={busy} checked={prefs.spoilers} onChange={()=>save({...prefs,spoilers:!prefs.spoilers})}/> Hide spoilers</label>}
 </div>
 {focus&&<button className={button} onClick={()=>reset()}>Back · Profile and revisions for {focus}</button>}
 {focus&&(focus.startsWith('team:')||focus.startsWith('player:'))&&<section className={box}>
 <h3 className="font-semibold">Confirmed affiliations</h3>
 {safe.filter(r=>r.doc.key===focus&&r.state==='approved').map(({doc:d,id})=><p key={id}>{d.name} · {d.kind==='Team'?'Roster '+(d.roster??'unavailable'):'Team '+(d.team??'unavailable')} · As published {d.published} · <a target="_blank" rel="noopener noreferrer" className="underline" href={d.url}>Source</a></p>)}
 <p>Participation and changes below reflect cited records on this page. Superseded entries are historical.</p></section>}
 {!list.length&&<p className={box}>No verified information matches this page. Missing schedules and results are unavailable.</p>}
 <div className="grid gap-3 lg:grid-cols-2">{list.map(r=>{
  const d=r.doc,s=model.sources.find(x=>x.id===r.source)!
  return <article className={box} key={r.id}>
   <p className="ed-kicker">{s.owner} · {d.kind} {!fresh(s)&&'· Stale — verify at source'}</p>
   <details open={admin}><summary>Source details</summary>{r.state} · Retrieved {new Date(r.received).toLocaleString()}</details>
   {admin?<><pre className="max-h-64 overflow-auto whitespace-pre-wrap">{r.id} · {JSON.stringify(d,null,2)}</pre>
   {valid(r)&&<a className="underline" href={d.url} target="_blank" rel="noopener noreferrer">Inspect original</a>}
   {['approve','conflict','withdraw'].map(a=><button className={button} disabled={busy||a==='approve'&&(!valid(r)||s.id==='od'||!['pending','conflict'].includes(r.state))} key={a} onClick={()=>review(s,a,r.id)}>{a}</button>)}</>:<>
   <Evidence game={game} item={d} p={prefs}/>
   {followable.includes(d.kind)&&follow(d.key)}
   <button className={button} onClick={()=>reset(d.key)}>Profile &amp; history</button>
   {!hiddenResult(d,prefs)&&d.refs.map(k=><button className={button} key={k} onClick={()=>reset(k)}>{k}</button>)}
   </>}
  </article>
 })}</div>
 {!admin&&section==='Overview'&&<section className={box}><h3>Professional Meta Watch</h3><Professional snapshot={{game,preferences:prefs,entries:safe.filter(r=>r.state==='approved').map(r=>r.doc),stats:model.stats}}/></section>}
 <button disabled={!page} className={button} onClick={()=>go(page-1)}>Previous</button> Page {page+1} <button className={button} disabled={rows.length<30} onClick={()=>go(page+1)}>Next</button>
 </>}
 </section>
}
