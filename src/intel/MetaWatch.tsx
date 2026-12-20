import {available} from '../intel/release.ts'
import {intelligence,suspended,windowOpen} from './operations.ts'
import {useEffect,useMemo,useState} from 'react'
import {supabase} from '../lib/supabase.ts'
import {useAppState} from '../context/AppState.tsx'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {desktopRecorder} from '../studio/desktopRecorder.ts'
import {getWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {card,secondaryButton as button} from '../styles/ui.ts'
import {safeLink,type Game} from './feed.ts'
import {effective,type Defaults,type Settings} from './personal.ts'
import {alerts,histories,observations,relevance,same,trend,validate,value,type Batch,type Observation,type Patch,type Source} from './meta.ts'
import {CharacterIntelligence,Comparison,MetaWidget} from './MetaViews.tsx'

const field='rounded-lg border border-line bg-card px-3 py-2 text-sm'
const box=card+' space-y-3 p-4 text-sm'
const dimensions=['metric','kind','version','platform','region','bracket','play','map','end'] as const
type Filters=Partial<Record<typeof dimensions[number],string>>
type Model={game:string;page:number;sources:Source[];batches:Batch[];links:Patch[];log:{created:string;action:string;note:string}[]}
const db=supabase!
function useDataset(game:string,page:number,admin:boolean,refresh:number,catalog:Game[]){
 const [model,set]=useState<Model>(),[failed,fail]=useState(false)
 useEffect(()=>{
  const c=new AbortController()
  set(undefined);fail(false)
  const fetchData=async(signal:AbortSignal)=>{
   const sources=await db.from('meta_sources').select('id,game,owner,url,methodology,rights,official,hours,enabled,last_good,failure').eq('game',game).limit(10).abortSignal(signal)
   if(sources.error)throw Error()
   const ids=sources.data.filter(s=>admin||s.enabled).map(s=>s.id)
   const data:Model={game,page,sources:sources.data,links:[],batches:[],log:[]}
   if(ids.length){
    let q=db.from('meta_batches').select('id,source,url,retrieved,state,data,replaces').in('source',ids)
    if(!admin)q=q.eq('state','approved')
    const res=await q.order('retrieved',{ascending:false}).order('id').range(page*6,page*6+5).abortSignal(signal)
    if(res.error)throw Error()
    data.batches=res.data
    if(admin){
     const log=await db.from('meta_log').select('created,action,note').in('source',ids).order('created',{ascending:false}).limit(30).abortSignal(signal)
     if(log.error)throw Error()
     data.log=log.data
    }
   }
   const links=await db.rpc('meta_patches',{g:game}).abortSignal(signal)
   if(links.error)throw Error()
   data.links=links.data
   return data
  }
  void (admin?fetchData(c.signal):intelligence.read('public','meta/'+game+'/'+page,c.signal,fetchData))
   .then(v=>{if(!c.signal.aborted)set(v)}).catch(()=>{if(!c.signal.aborted)fail(true)})
  return ()=>c.abort()
 },[game,page,admin,refresh,catalog])
 return {model:model?.game===game&&model.page===page?model:undefined,failed}
}
function SourceCard({source:s}:{source:Source}){
 return <details className={box}><summary className="cursor-pointer">{s.owner} · {s.official?'Official':'Third party'} · {!s.enabled?'Disabled':s.failure?'Unavailable':!s.last_good?'Awaiting data':Date.now()-Date.parse(s.last_good)>s.hours*3600000?'Stale':'Retrieved'}</summary>
 <p>{s.methodology}</p><p>{s.rights}</p>
 <p>Refresh interval · {s.hours} hours · Last retrieval {s.last_good?new Date(s.last_good).toLocaleString():'unavailable'}</p>
 <a href={safeLink(s.url)} target="_blank" rel="noopener noreferrer" className="text-accent-soft">Inspect source</a></details>
}
function Review({data,refresh}:{data:Model;refresh:()=>void}){
 const [note,write]=useState(''),[status,say]=useState(''),[busy,lock]=useState(false)
 async function review(src:string,decision:string,bid:string|null=null){
  if(note.trim().length<10){say('Document rights, source and methodology first.');return}
  if(!window.confirm('Confirm '+decision+' for '+src+'?'))return
  lock(true)
  try{
   const {error}=await db.rpc('meta_review',{src,bid,decision,reason:note})
   if(error)throw Error()
   refresh()
  }catch{say('Review failed. Verify source status and permissions.')}finally{lock(false)}
 }
 return <div className={box}>
  <label>Review note <input maxLength={500} className={field} value={note} onChange={e=>write(e.target.value)}/></label>
  <p role="status">{status}</p>
  {data.sources.map(s=><div key={s.id}><button className={button} disabled={busy} onClick={()=>review(s.id,s.enabled?'disable':'enable')}>{s.enabled?'Disable':'Enable'} {s.owner}</button></div>)}
  <p>Approve only after confirming rights, definitions and collection windows. Corrections require a new server import referencing the original ID.</p>
  {data.batches.map(b=>{
   let valid=true
   try{validate(data.sources.find(s=>s.id===b.source)!.game,b.data)}catch{valid=false}
   return <details key={b.id}><summary>{b.state} · {b.retrieved} · {b.id}</summary>
    <a className="underline" href={safeLink(b.url)} target="_blank" rel="noopener noreferrer">Inspect dataset source</a>
    {b.replaces&&<p>Replaces {b.replaces}</p>}
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify(b.data,null,2)}</pre>
    {!valid&&<p>Validation failed</p>}
    {b.state==='pending'&&valid&&<button className={button} disabled={busy} onClick={()=>review(b.source,'approve',b.id)}>Approve dataset</button>}
    {['pending','approved'].includes(b.state)&&<button className={button} disabled={busy} onClick={()=>review(b.source,'withdraw',b.id)}>Withdraw</button>}
   </details>
  })}
  <details><summary>Review a patch association</summary>
   <p>Verify that the official change took effect at the start of the approved post-patch window. Enter the exact name, version and one-based claim number. Document the date evidence in the review note above.</p>
   <form className="grid gap-2" onSubmit={async e=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget),remove=f.has('remove')
    if(note.trim().length<10){say('Add a review note first.');return}
    if(!window.confirm(remove?'Remove this patch association?':'Confirm effective date and link this claim?'))return
    lock(true)
    try{
     const {error}=await db.rpc('meta_associate',{bid:f.get('Snapshot ID'),aid:f.get('Article ID'),rev:Number(f.get('Revision')),idx:Number(f.get('Claim'))-1,subject:f.get('Entity'),prior_version:f.get('Previous version'),remove_link:remove,reason:note})
     if(error)throw Error()
     refresh()
    }catch{say('Association rejected. Check the claim, live status, version, platform and snapshot.')}finally{lock(false)}
   }}>
    {['Snapshot ID','Article ID','Revision','Claim','Entity','Previous version'].map(k=><label key={k}>{k} <input className={field} name={k} required maxLength={100}/></label>)}
    <label><input type="checkbox" name="remove"/> Remove association</label>
    <button disabled={busy} className={button}>Save review</button>
   </form>
  </details>
  <h3>Ingestion and reviews</h3>{data.log.map((l,i)=><p key={i}>{l.created} · {l.action} · {l.note}</p>)}
 </div>
}
function Explore({data,p,defaults,game,following,current}:{data:Model;p:Settings;defaults:Defaults;game:string;following:string[];current:boolean}){
 const [filters,filter]=useState<Filters>({}),[index,choose]=useState(0),[other,compare]=useState(''),[limit,more]=useState(18)
 const [movement,setMovement]=useState('')
 const [visible,show]=useState(!document.hidden),[message,say]=useState('')
 const policy=useResourcePolicy()
 const {notificationsEnabled}=useAppState()
 useEffect(()=>{
  const sync=()=>show(!document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>document.removeEventListener('visibilitychange',sync)
 },[])
 const profile=useMemo(()=>effective(p,defaults,game),[p,defaults,game])
 const result=useMemo(()=>{
  const all:Observation[]=[]
  let invalid=0
  for(const batch of data.batches){
   try{all.push(...observations(data.sources.find(s=>s.id===batch.source)!,batch))}
   catch{invalid++}
  }
  return {all,invalid}
 },[data,visible])
 const {all,invalid}=result
 const series=useMemo(()=>histories(all.filter(r=>dimensions.every(k=>!filters[k]||filters[k]===r[k])))
  .filter(h=>!movement||trend(h).label===movement)
  .sort((x,y)=>relevance(y[0],profile,following)-relevance(x[0],profile,following)||x[0].entity.localeCompare(y[0].entity)),[all,filters,profile,following,movement])
 const selected=series[index],latest=selected?.at(-1)
 const alternatives=latest?series.map(h=>h.at(-1)!).filter(o=>same(latest,o,true)&&!o.stale&&o.value!==null):[]
 const second=alternatives.find(o=>o.entity===other)
 const coverage=all.length?all.length+' reviewed observations on this page · '+all.filter(o=>o.stale).length+' stale. Missing values are unavailable.':'No reviewed statistics for this game on this page.'
 const snapshot={game,series,links:data.links,favorites:profile.favorites,coverage}
 const quiet=suspended(policy)||!visible
 useEffect(()=>{
  if(!available('notifications')||!windowOpen(p)||!current||quiet||!notificationsEnabled||!p.metaAlerts.length||!following.includes(game)||p.delivery!=='In Intel with reminder'||!['All followed game updates','Competitive announcements'].includes(p.mode))return
  const c=new AbortController()
  void (async()=>{
   const {policy:overlay}=await desktopBridge.overlay.getSettings()
   if(overlay.dnd==='on'&&(overlay.until===null||overlay.until>Date.now())||desktopRecorder.getRecordingState()!=='idle'||getWorkspaceActivity().length)return
   const sent=new Set<string>()
   for(const h of histories(all)){
    const b=h.at(-1)!,source=data.sources.find(s=>s.id===b.source)!
    if(p.mode==='Competitive announcements'&&b.play!=='Professional')continue
    for(const category of alerts(h,source,profile,data.links,p.metaAlerts)){
     const key=b.batch+category
     if(sent.has(key))continue
     if(c.signal.aborted||document.hidden||sent.size>=8)return
     sent.add(key)
     const response=await db.rpc('meta_notice',{bid:b.batch,category}).abortSignal(c.signal)
     if(response.data&&!c.signal.aborted&&!document.hidden)say(old=>[old,category+' · '+b.entity+' · '+b.metric+' · '+source.owner].filter(Boolean).slice(-8).join(' / '))
    }
   }
  })().catch(()=>{})
  return ()=>c.abort()
 },[current,quiet,notificationsEnabled,p,following,game,all,data,profile])
 return <>
  {!quiet&&message&&<p role="status" className={box}>{message}</p>}
  <div className="grid gap-3 md:grid-cols-2"><MetaWidget snapshot={snapshot} kind="Statistical coverage"/><MetaWidget snapshot={snapshot} kind="Recent balance changes"/></div>
  {!!invalid&&<p role="alert">Invalid datasets withheld · {invalid}</p>}
  {all.length>0&&<>
   <div className="flex flex-wrap gap-2"><label className="flex flex-col gap-1 text-xs">Trend
    <select className={field} value={movement} onChange={e=>{setMovement(e.target.value);choose(0);compare('')}}>
     <option value="">All classifications</option>{['Rising','Declining','Emerging','Stable','Insufficient data'].map(v=><option key={v}>{v}</option>)}
    </select></label>{dimensions.map(k=>{
    const opts=[...new Set(all.map(r=>r[k]).filter(Boolean) as string[])].sort()
    return <label key={k} className="flex flex-col gap-1 text-xs capitalize">{k==='end'?'Period ending':k}
     <select className={field} value={filters[k]??''} disabled={!opts.length} onChange={e=>{filter({...filters,[k]:e.target.value});choose(0);compare('')}}>
      <option value="">{opts.length?'All':'Unavailable'}</option>{opts.map(v=><option key={v}>{v}</option>)}
     </select></label>
   })}</div>
   <MetaWidget snapshot={snapshot} kind="Trending in your games"/>
   <div className="grid gap-4 lg:grid-cols-[minmax(220px,1fr)_2fr]">
    <div className={box+' max-h-[650px] overflow-auto'}>
     <h3>{profile.styles.includes('Competitive')?'Competitive observations':'Reported statistics'}</h3>
     <p className="text-muted">{following.includes(game)?'Followed game · ':''}Ordered by platform, roles and favorites when available.</p>
     {!series.length&&<p>No observations match.</p>}
     {series.slice(0,limit).map((h,i)=>{const b=h.at(-1)!
      return <button key={i} className="block w-full rounded-lg border border-line p-3 text-left aria-pressed:border-accent" aria-pressed={index===i} onClick={()=>{choose(i);compare('')}}>
       <strong>{b.entity}</strong>{profile.favorites.includes(b.entity)?' · Favorite':''} · {value(b)}<span className="block text-xs text-muted">{b.metric} · {trend(h).label}</span>
      </button>})}
     {series.length>limit&&<button className={button} onClick={()=>more(limit+18)}>Show more</button>}
    </div>
    {latest&&<div className={box}>
     <CharacterIntelligence rows={selected} links={data.links} active={!quiet}/>
     {quiet&&<p>Charts paused by resource settings or gameplay.</p>}
     <label>Compare <select className={field} disabled={!alternatives.length||latest.stale||latest.value===null} value={other} onChange={e=>compare(e.target.value)}>
      <option value="">{alternatives.length?'Choose entity':'No compatible observations'}</option>
      {alternatives.map(o=><option key={o.entity}>{o.entity}</option>)}
     </select></label>
     {second&&!quiet&&<Comparison a={latest} b={second}/>}
     <details><summary>How trends are assessed</summary>Same population, metric and definition, matching version and adjacent equal windows. At least 1,000 observations per window. Changes must exceed two percentage points plus both uncertainty margins. A lower bound of 50% marks high selection or frequent bans. No causal conclusion.</details>
    </div>}
   </div>
  </>}
 </>
}
export function MetaHighlights({game,games}:{game:string;games:Game[]}){
 const {model}=useDataset(game,0,false,0,games)
 const series=useMemo(()=>{
  if(!model||model.game!==game)return []
  const all:Observation[]=[]
  for(const batch of model.batches){
   try{all.push(...observations(model.sources.find(s=>s.id===batch.source)!,batch))}
   catch{/* Ignore invalid snapshots just as in Explore. */}
  }
  return histories(all).filter(h=>trend(h).significant)
 },[game,model])
 if(!model||!series.length)return null
 return <MetaWidget kind="Trending in your games" size="standard" snapshot={{game,series,links:model.links,favorites:[],coverage:''}}/>
}
export function MetaWatch({games,p,defaults,following,admin=false,initialGame}:{initialGame?:string;games:Game[];p:Settings;defaults:Defaults;following:string[];admin?:boolean}){
 const [game,select]=useState(games.find(g=>g.id===initialGame)?.id??following.find(id=>p.games[id]?.tier==='Primary')??following[0]??games[0]?.id??'')
 const [page,go]=useState(0),[refresh,bump]=useState(0)
 const {model,failed}=useDataset(game,page,admin,refresh,games)
 return <section className="space-y-4">
  <header className="flex flex-wrap items-end justify-between gap-3">
   <div><p className="intel-kicker">APX Intel / {admin?'Source administration':'Statistical evidence'}</p><h2 className="text-2xl font-semibold">Meta Watch</h2></div>
   <label>Game <select value={game} className={field} onChange={e=>{select(e.target.value);go(0)}}>{games.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
  </header>
  {failed?<p role="alert">Statistical service unavailable. Verify the migration and refresh Intel.</p>:!model?<p role="status">Loading reviewed coverage…</p>:<>
   {!model.sources.length&&<p className={box}>Unsupported coverage · No approved statistical provider registered.</p>}
   {model.sources.length>0&&<details open={admin}><summary>Sources &amp; methodology · {model.sources.length} registered</summary>{model.sources.map(s=><SourceCard source={s} key={s.id}/>)}</details>}
   {admin?<Review data={model} refresh={()=>bump(refresh+1)}/>:<Explore key={game+page} data={model} game={game} p={p} defaults={defaults} following={following} current={page===0}/>}
   <div className="flex gap-2"><button className={button} disabled={!page} onClick={()=>go(page-1)}>Newer snapshots</button><button className={button} disabled={model.batches.length<6} onClick={()=>go(page+1)}>Older snapshots</button></div>
  </>}
 </section>
}
