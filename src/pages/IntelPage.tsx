import {Story,Following,Reader} from '../intel/Editorial.tsx'
import {distinct} from '../intel/editorial.ts'
import '../intel/editorial.css'
import {blocked,issues,reusable} from '../intel/recovery.ts'
import {available} from '../intel/release.ts'
import {onboardingStyles} from '../intel/experience.ts'
import '../intel/edition.css'
import {PersonalHome} from '../intel/PersonalHome.tsx'
import {PersonalSettings} from '../intel/PersonalSettings.tsx'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {effective,normalize,watchEpoch,type Settings,type Defaults,type Item} from '../intel/personal.ts'
import {PatchPanel,PatchAdmin} from '../intel/PatchPanel.tsx'
import {useEffect,useRef,useState} from 'react'
import {Bookmark,ExternalLink,RefreshCw} from 'lucide-react'
import {useAuth} from '../context/AuthContext.tsx'
import {supabase} from '../lib/supabase.ts'
import {card,secondaryButton} from '../styles/ui.ts'
import {availability,patch,safeLink,selections,type Article,type Game,type Job,type Revision,type Source} from '../intel/feed.ts'

import {lazy,Suspense} from 'react'
import {useLocation} from 'react-router-dom'
import type {Seed} from '../intel/AskEntry.tsx'
import {intelligence} from '../intel/operations.ts'
const Operations=lazy(()=>import('../intel/OperationsPanel.tsx'))
const Ask=lazy(()=>import('../intel/AskIntel.tsx'))
const Competitive=lazy(()=>import('../intel/Competitive.tsx'))
const MetaWatch=lazy(()=>import('../intel/MetaWatch.tsx').then(m=>({default:m.MetaWatch})))
const tabs=['For You','All Intel','Meta Watch','Competitive','Ask Intel','Patch Notes','Game News','Saved','Settings']
const field='rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink'
const button=secondaryButton+' motion-reduce:transition-none'
const date=(s:string|null)=>s?new Date(s).toLocaleString():'Unavailable'
const limit=24
type Catalog={exceptions:{article:string;title:string;reason:string}[];p:Settings;defaults:Defaults;last:string|null;feedback:{article_id:string;choice:string;intel_articles:{title:string}|null}[];games:Game[];sources:Source[];following:string[];tags:string[];staff:boolean;jobs:Job[];history:Revision[]}
function SourceLink({url,label}:{url:string;label:string}){
 return safeLink(url)?<a className="inline-flex items-center gap-1 text-sm text-accent-soft hover:underline" href={safeLink(url)} target="_blank" rel="noopener noreferrer">{label} <ExternalLink size={13}/></a>:<span>Link unavailable</span>
}
export function IntelPage(){
 const {user}=useAuth()
 return user&&supabase?<Workspace key={user.id} uid={user.id}/>:<p className="p-6">Sign in with APX to use Intel.</p>
}
function Workspace({uid}:{uid:string}){
 const db=supabase!
 const cache=useRef(new Map<string,{at:number;query:string;version:number;items:Article[]}>())
 const [catalog,setCatalog]=useState<Catalog>()
 const [articles,setArticles]=useState<Article[]>([])
 const location=useLocation()
 const seed=location.state?.ask as Seed|undefined
 const libraryGame=typeof location.state?.libraryGame==='string'&&/^[a-z0-9_]{1,48}$/.test(location.state.libraryGame)?String(location.state.libraryGame):''
 const section=String(location.state?.librarySection??'')
 const [tab,choose]=useState(seed?'Ask Intel':libraryGame&&['Patch Notes','For You','Competitive','Meta Watch','Saved','Settings'].includes(section)?section:libraryGame?'All Intel':tabs[0])
 useEffect(()=>{if(seed)choose('Ask Intel')},[location.key,seed])
 const asking=tab==='Ask Intel'
 const [askAdmin,manageAsk]=useState(false)
 const [game,filter]=useState(libraryGame)
 const [category,tag]=useState('')
 const [search,query]=useState(libraryGame&&typeof location.state?.libraryTitle==='string'?String(location.state.libraryTitle).slice(0,80):'')
 const [page,go]=useState(0)
 const [version,reload]=useState(0)
 const [busy,setBusy]=useState(false)
 const [writing,setWriting]=useState(false)
 const [error,fail]=useState('')
 const [faults,report]=useState<string[]>([])
 const unavailable=blocked(tab,faults)
 const [offline,setOffline]=useState(false)
 const [updated,stamp]=useState('')
 const [auditPage,auditGo]=useState(0)
 const operations=tab==='Operations'
 const admin=tab==='Administration'
 useEffect(()=>{
  const c=new AbortController()
  void db.rpc('intel_cache_ttl').abortSignal(c.signal).then(({data})=>{
   if(!c.signal.aborted)intelligence.ttl=Number.isInteger(data)&&data>=5&&data<=300?1000*data:60000
  })
  return ()=>{c.abort();intelligence.clear()}
 },[uid,db])
 const settings=tab==='Settings'
 const home=tab==='For You'
 const setup=admin||settings||asking||operations
 const competitive=tab==='Competitive'
 const [compAdmin,showComp]=useState(false)
 const meta=tab==='Meta Watch'
 const [statsAdmin,showStats]=useState(false)
 const policy=useResourcePolicy()
 const optional=policy.optional&&!policy.game&&policy.profile!=='Low Resource'&&policy.profile!=='Gaming Priority'
 const stale=useRef(false)
 useEffect(()=>{
  if(setup){cache.current.clear();intelligence.clear();return}
  if(!optional){stale.current=true;cache.current.clear();intelligence.clear();return}
  if(stale.current){stale.current=false;reload(v=>v+1)}
  const resume=()=>{if(stale.current&&!document.hidden){stale.current=false;reload(v=>v+1)}}
  document.addEventListener('visibilitychange',resume)
  const stop=watchEpoch(fn=>{
   const ch=db.channel('intel-freshness-'+uid).on('postgres_changes',{event:'UPDATE',schema:'public',table:'intel_feed_epoch'},fn).subscribe()
   return ()=>{void db.removeChannel(ch)}
  },()=>{
   cache.current.clear()
   if(!document.hidden)reload(v=>v+1)
   else stale.current=true
  })
  return ()=>{stop();document.removeEventListener('visibilitychange',resume)}
 },[db,uid,optional,setup])
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal
  intelligence.clear();report([])
  setBusy(true);fail('');setOffline(false);stamp('');setCatalog(undefined)
  async function load(){
   const [games,sources,profile,answers,prefs,categories,staff,personal]=await Promise.all([
    db.from('intel_games').select('id,title,aliases,competitive_url,publisher').order('title').limit(500).abortSignal(signal),
    db.from('intel_sources').select('id,game_id,name,url,category,method,minutes,limitation,verified,enabled,attempted,succeeded,failures,due').order('name').limit(1000).abortSignal(signal),
    db.from('profile_games').select('game_id').eq('user_id',uid).limit(500).abortSignal(signal),
    db.from('apx_onboarding_state').select('answers').eq('user_id',uid).abortSignal(signal).maybeSingle(),
    db.from('intel_preferences').select('game_id,following').eq('user_id',uid).limit(500).abortSignal(signal),
    db.from('intel_categories').select('name').order('name').limit(100).abortSignal(signal),
    db.rpc('is_apx_feedback_admin_session').abortSignal(signal),
    db.from('intel_profiles').select('settings,last_brief').eq('user_id',uid).abortSignal(signal).maybeSingle()
   ])
   if(signal.aborted)return
   const problems=issues({intel_games:games,intel_sources:sources,profile_games:profile,apx_onboarding_state:answers,intel_preferences:prefs,intel_categories:categories,staff,intel_profiles:personal})
   const options=answers.data?.answers
   const strings=(value:unknown)=>Array.isArray(value)?value.filter(v=>typeof v==='string'):[]
   const p=normalize(personal.data?.settings)
   const defaults={styles:onboardingStyles(strings(options?.interests),options?.experience??options?.preferences?.experience),platforms:strings(options?.platforms)}
   const following=selections((games.data??[]),p.inherit?(profile.data??[]).map(v=>v.game_id):[],p.inherit?strings(options?.games):[],(prefs.data??[]))
   let feedback:Catalog['feedback']=[]
   if(settings){
    const res=await db.from('intel_feedback').select('article_id,choice,intel_articles(title)').eq('user_id',uid).not('choice','is',null).order('article_id').limit(100).abortSignal(signal)
    if(res.error)problems.push(...issues({intel_feedback:res}))
    else feedback=res.data as unknown as Catalog['feedback']
   }
   let jobs:Job[]=[],history:Revision[]=[],exceptions:Catalog['exceptions']=[]
   if(admin&&staff.data===true){
    const [recent,revs,review]=await Promise.all([
     db.from('intel_jobs').select('*').order('started',{ascending:false}).range(auditPage*50,auditPage*50+49).abortSignal(signal),
     db.from('intel_revisions').select('*').order('recorded',{ascending:false}).order('article_id').range(auditPage*50,auditPage*50+49).abortSignal(signal),
     db.rpc('intel_scope_review').abortSignal(signal)])
    if(recent.error||revs.error||review.error)throw Error()
    exceptions=review.data
    jobs=recent.data;history=revs.data
   }
   if(!signal.aborted){
    setOffline([games,sources].some(r=>r.error)&&[games,sources,profile,answers,prefs,categories,personal,staff].every(r=>!r.error||r.status===0||r.status>=500))
    report(problems)
    setCatalog({exceptions,p,defaults,last:personal.data?.last_brief??null,feedback,games:(games.data??[]),sources:(sources.data??[]),following,tags:(categories.data??[]).map(t=>t.name),staff:staff.data===true,jobs,history})
    if(!problems.length&&setup)stamp(new Date().toLocaleString())
   }
  }
  load().catch(()=>{if(!signal.aborted)fail('Could not refresh this view. Check your connection and retry.')})
   .finally(()=>{if(!signal.aborted)setBusy(false)})
  return ()=>controller.abort()
 },[uid,version,db,admin,auditPage,settings])
 useEffect(()=>{
  setArticles([]);if(!setup)stamp('')
  if(!catalog||unavailable||setup||home||meta||competitive)return
  const c=new AbortController()
  setBusy(true);fail('')
  async function feed(){
   const key=JSON.stringify([tab,game,category,search,page,catalog!.sources.filter(s=>s.verified&&s.method==='steam').map(s=>s.id)])
   const hit=cache.current.get(key)
   if(hit&&hit.version===version&&Date.now()-hit.at<intelligence.ttl){
    intelligence.hits++;setArticles(hit.items);stamp(new Date(hit.at).toLocaleString());return
   }
   intelligence.misses++

   const verified=catalog!.sources.filter(s=>s.verified&&s.method==='steam').map(s=>s.id)
   if(!verified.length){if(!c.signal.aborted)fail('No verified announcement feeds are available. Check Settings for source status.');return}
   let q=db.from('intel_articles').select('id,game_id,source_id,title,url,published,retrieved,categories,state,scope,revision,intel_feedback(choice),'+(tab==='Saved'?'intel_saved!inner':'intel_saved')+'(article_id)')
    .in('state',['verified','revised','corrected']).in('scope->>status',['announced','confirmed live','testing','scheduled','proposed']).in('source_id',verified)
   if(tab==='Patch Notes')q=q.overlaps('categories',patch)
   if(tab==='Game News')q=q.not('categories','ov','{"Patch notes",Hotfix,Balance,Gameplay,Ranked}')
   if(game)q=q.eq('game_id',game)
   if(category)q=q.contains('categories',[category])
   if(search)q=q.ilike('title','%'+search.replace(/[%_*\\]/g,' ')+'%')
   const {data,error,status}=await q.order('published',{ascending:false,nullsFirst:false}).order('id').range(page*limit,page*limit+limit).abortSignal(c.signal)
   if(c.signal.aborted)return
   if(error){
    if(hit&&reusable(status,Date.now()-hit.at,tab)){
     setArticles(hit.items);stamp(new Date(hit.at).toLocaleString())
     fail('Refresh failed. Showing previously verified headlines. Details may have changed.')
     return
    }
    cache.current.delete(key)
    throw Error()
   }
   if(!c.signal.aborted){
    if(cache.current.size>=8)cache.current.delete(cache.current.keys().next().value!)
    const items=(data as unknown as (Article&{intel_feedback:{choice:string}[]})[]).map(a=>({...a,feedback:a.intel_feedback?.[0]?.choice}))
    cache.current.set(key,{at:Date.now(),query:JSON.stringify([tab,game,category,search,page]),version,items})
    setArticles(items);stamp(new Date().toLocaleString())
   }
  }
  feed().catch(()=>{if(!c.signal.aborted)fail('Could not load articles. Refresh to retry.')}).finally(()=>{if(!c.signal.aborted)setBusy(false)})
  return ()=>c.abort()
 },[catalog,tab,game,category,search,page,db,setup,unavailable])
 async function change(action:PromiseLike<{error:unknown}>){
  setWriting(true);fail('')
  try{if((await action).error)throw Error();cache.current.clear();reload(v=>v+1)}
  catch{fail('Change could not be confirmed. Refresh and try again.')}
  finally{setWriting(false)}
 }
 const cached=offline&&unavailable?Array.from(cache.current.values()).reverse().find(snapshot=>
  snapshot.query===JSON.stringify([tab,game,category,search,page])&&reusable(0,Date.now()-snapshot.at,tab)&&snapshot.items.length
 ):undefined
 const entries=distinct(articles.slice(0,limit))
 async function resetIntel(all:boolean){
  if(!window.confirm(all?'Delete your Intel preferences, history and overrides?':'Clear feedback and hidden articles?'))return
  if(all)try{localStorage.removeItem('apx.intel.suppress.'+uid)}catch{/* Local storage unavailable */}
  await change(db.rpc('intel_reset_personal',{clear_profile:all}))
 }
 const saveProfile=(p:Settings)=>change(db.from('intel_profiles').upsert({user_id:uid,settings:p}))
 const vote=(article_id:string,choice:string|null)=>change(db.from('intel_feedback').upsert({user_id:uid,article_id,choice}))
 const [reading,read]=useState<Article>()
 const [related,pool]=useState<Article[]>([])
 useEffect(()=>{read(undefined);pool([])},[version,tab])
 function save(a:Article){
  change(a.intel_saved?.length?db.from('intel_saved').delete().eq('user_id',uid).eq('article_id',a.id):db.from('intel_saved').insert({user_id:uid,article_id:a.id}))
 }
 function story(a:Article,hero=false,others=entries,live=false){
  return <Story key={a.id} a={a} title={catalog?.games.find(g=>g.id===a.game_id)?.title??'Game update'} source={catalog?.sources.find(x=>x.id===a.source_id)} hero={hero} patch={tab==='Patch Notes'} live={live} busy={writing} save={()=>save(a)} open={()=>{pool(distinct(others));read(a)}}/>
 }
 function article(a:Article){
    if(!catalog)return null
    const {p,defaults}=catalog
    const g=effective(p,defaults,a.game_id)
    const feedback=(a as Item).feedback
    const source=catalog.sources.find(s=>s.id===a.source_id)
    const saved=!!a.intel_saved?.length
    return <article key={a.id} className={card+' space-y-3 p-5'}>
     <div className="flex items-start justify-between gap-2"><div>
      <p className="text-xs text-accent-soft">{catalog.games.find(g=>g.id===a.game_id)?.title} · {a.categories.join(' · ')}</p>
      <h2 className="mt-2 break-words text-lg font-semibold">{a.title}</h2></div>
      <button className={button} disabled={writing} aria-pressed={saved} onClick={()=>save(a)}><Bookmark size={14}/>{saved?'Unsave':'Save for later'}</button>
     </div>
     <p className="text-sm text-ink">Official source · {a.scope.reverted?'Reverted · withheld from live conclusions · ':a.scope.correction?'Correction · ':''}{a.scope.status==='confirmed live'?'Announced · Check analysis for live confirmation':a.scope.status} · Version {a.scope.gameVersion??'unspecified'} · {a.scope.platforms?.length?'Platforms mentioned: '+a.scope.platforms.join(', '):'Platform unspecified'}</p>
     <p className="text-xs text-muted">Published {date(a.published)} · {catalog.games.find(g=>g.id===a.game_id)?.publisher}</p>
     <details><summary>Source details</summary>Retrieved {date(a.retrieved)} · Revision {a.revision}{source&&<p>{availability(source)} · {source.limitation}</p>}</details>
     {source&&<div className="flex flex-wrap items-center gap-3"><SourceLink url={a.url} label={'Read original · '+source.name}/></div>}
     <PatchPanel key={a.id+':'+a.revision} article={a} preference={g} track={()=>{if(!p.history)return;void db.from('intel_feedback').upsert({user_id:uid,article_id:a.id,opened:new Date().toISOString()}).then(({error})=>{if(error)fail('Reading history unavailable.')})}}/>
     <details><summary className="cursor-pointer text-sm">Personalize recommendations</summary>
      <p className="mt-2 text-xs text-muted">Feedback adjusts For You only. Topic follows apply to this game. Review and undo changes in Intel Settings.</p>
      <div className="mt-2 flex flex-wrap gap-2">{['More like this','Less like this','Not relevant','Hide this article'].map(x=>
       <button className={button} disabled={writing||(!p.learning&&x.includes('like this'))} aria-pressed={feedback===x} key={x} onClick={()=>vote(a.id,feedback===x?null:x)}>{x}</button>)}
       {a.categories.map(t=><button className={button} disabled={writing} key={t} onClick={()=>saveProfile({...p,games:{...p.games,[a.game_id]:{...p.games[a.game_id],topics:g.topics.includes(t)?g.topics.filter(x=>x!==t):[...g.topics,t]}}})}>{g.topics.includes(t)?'Unfollow':'Follow'} this topic · {t}</button>)}
      </div>
     </details>
    </article>
 }
 const strip=catalog&&<Following ids={catalog.following} list={catalog.games} active={game} filter={id=>{filter(id);go(0)}} manage={()=>{setCatalog(undefined);choose('Settings')}}/>
 return <section data-view={tab} data-quiet={!optional||!policy.animations} className="apx-intel ed-page mx-auto space-y-3 p-4 text-ink sm:p-6">
  {catalog&&reading&&<Reader a={reading} title={catalog.games.find(g=>g.id===reading.game_id)?.title??'Intel'} close={()=>read(undefined)} open={read} related={related.filter(a=>a.game_id===reading.game_id&&a.id!==reading.id).slice(0,3)}>{article(reading)}</Reader>}
  <header className="flex flex-wrap items-center justify-between gap-4">
   <div><h1 className="text-2xl font-semibold">APX Intel</h1><p className="text-sm text-muted">Official news &amp; patch coverage</p></div>
   <button className={button} disabled={busy||writing} onClick={()=>reload(v=>v+1)}><RefreshCw size={15}/> Refresh</button>
  </header>
  <nav aria-label="Intel" className="flex flex-wrap gap-2">{[...tabs,...(catalog?.staff?['Administration','Operations']:[])].map(t=>
   <button key={t} className={button+(tab===t?' border-accent bg-accent/15':'')} aria-pressed={tab===t} onClick={()=>{if(settings!==(t==='Settings')||admin!==(t==='Administration')||auditPage)setCatalog(undefined);choose(t);auditGo(0);go(0);filter('');tag('');query('');fail('')}}>{t}</button>)}</nav>
  <p role="status" className="text-xs text-muted">{busy?'Loading Intel…':writing?'Saving…':updated?'Last successful check '+updated:''}</p>
  {catalog&&faults.length>0&&<div role="status" className="text-sm text-muted">
   {unavailable?tab+' cannot load its required data right now.': 'Some Intel services are unavailable.'}
   <button className={button} disabled={busy} onClick={()=>reload(v=>v+1)}>Retry</button>
   {settings&&<details><summary>Troubleshooting</summary>{faults.map(f=><p key={f}>{f}</p>)}</details>}
  </div>}
  {cached&&<section className={card+' space-y-2 p-4'}>
   <h2>Offline headlines · last checked {new Date(cached.at).toLocaleString()}</h2>
   <p>These previously verified announcements may have changed.</p>
   {cached.items.slice(0,limit).map(a=><p key={a.id}><SourceLink url={a.url} label={a.title}/></p>)}
  </section>}
  {error&&<p role="alert" className="text-sm text-accent-soft">{error}</p>}
  {catalog?.staff&&operations&&<Suspense fallback="Loading operations…"><Operations/></Suspense>}
  {catalog&&!unavailable&&((asking&&!available('ask'))||(competitive&&!available('competitive'))||(meta&&!available('meta')))&&<p role="status">{tab} is disabled in this build. {asking?'No AI request was sent.':'Check All Intel for official announcements.'}</p>}
  {catalog&&!unavailable&&asking&&available('ask')&&<Suspense fallback="Loading Ask Intel…"><Ask key={uid+':'+location.key} games={catalog.games} uid={uid} defaults={catalog.defaults} settings={catalog.p} following={catalog.following} seed={seed}/></Suspense>}
  {catalog&&!unavailable&&competitive&&available('competitive')&&<Suspense fallback="Loading competitions…"><Competitive initialGame={libraryGame} uid={uid} games={catalog.games} following={catalog.following} defaults={catalog.defaults} p={catalog.p}/></Suspense>}
  {catalog&&!unavailable&&meta&&available('meta')&&<Suspense fallback={<p role="status">Loading Meta Watch…</p>}><MetaWatch initialGame={libraryGame} games={catalog.games} p={catalog.p} defaults={catalog.defaults} following={catalog.following}/></Suspense>}
  {catalog&&!unavailable&&!setup&&!meta&&!competitive&&<>
   {!home&&strip}
   <div className="ed-tools flex flex-wrap gap-2">
    <select className={field} aria-label="Game" value={game} onChange={e=>{filter(e.target.value);go(0)}}><option value="">All games</option>{catalog.games.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
    <select className={field} aria-label="Category" value={category} onChange={e=>{tag(e.target.value);go(0)}}><option value="">All categories</option>{catalog.tags.map(t=><option key={t}>{t}</option>)}</select>
    <form key={tab} className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();query(String(new FormData(e.currentTarget).get('title')).trim());go(0)}}>
     <input type="search" name="title" aria-label="Search titles" placeholder="Search titles" defaultValue={search} maxLength={80} className={field}/><button className={button}>Search</button>
    </form>
   </div>
   {home?<PersonalHome strip={strip} sources={catalog.sources} key={game+':'+version} games={catalog.games} following={catalog.following} defaults={catalog.defaults} p={catalog.p} last={catalog.last} game={game} category={category} search={search} filter={filter} render={(row,hero,others)=>story(row.a,hero,others,row.live)} refresh={()=>reload(v=>v+1)}/>:<>
    {!busy&&!error&&!entries.length&&<p className={card+' p-6'}>No verified updates match this view. Check source availability in Settings.</p>}
    <div className="ed-grid">{entries.map((a,i)=>story(a,i===0&&page===0&&tab==='All Intel'))}</div>
    <div className="flex gap-2"><button className={button} disabled={!page||busy} onClick={()=>go(page-1)}>Previous</button><button className={button} disabled={articles.length<=limit||busy} onClick={()=>go(page+1)}>Next</button></div>
   </>}
  </>}
  {catalog&&!unavailable&&!asking&&!operations&&setup&&(!admin||catalog.staff)&&<>
   {!admin&&!faults.length&&<PersonalSettings initial={catalog.p} games={catalog.games} defaults={catalog.defaults} tags={catalog.tags} save={saveProfile} feedback={catalog.feedback} clear={id=>vote(id,null)} reset={resetIntel}/>}
   {!admin&&!faults.length&&<div className={card+' space-y-3 p-5'}>
    <h2 className="font-semibold">Follow games</h2>
    <p className="text-sm text-muted">{catalog.p.inherit?'Selections start with your APX games.':'Only explicit selections are used.'} Overrides affect Intel only.</p>
    <div className="grid gap-3 sm:grid-cols-2">{catalog.games.map(g=><label key={g.id}>
     <input type="checkbox" className="mr-2 accent-accent" disabled={writing} checked={catalog.following.includes(g.id)} onChange={e=>change(db.from('intel_preferences').upsert({user_id:uid,game_id:g.id,following:e.target.checked,updated:new Date().toISOString()}))}/>{g.title}
    </label>)}</div>
    <button className={button} disabled={writing} onClick={()=>change(db.from('intel_preferences').delete().eq('user_id',uid))}>Use profile games</button>
   </div>}
   {settings&&faults.length>0&&<p>Preference changes are paused until your settings can be loaded safely.</p>}
   <details open={admin}><summary className="font-semibold">Source availability</summary>
   {catalog.sources.map(s=><details className={card+' p-4 text-sm'} key={s.id}>
    <summary className="cursor-pointer">{s.name} · {availability(s)}</summary>
    <div className="mt-3 space-y-2 text-muted">
     <SourceLink url={s.url} label={s.category+' · '+s.method}/>
     <p>{s.verified?'Verified source':'Unverified'} · {s.limitation}</p>
     <p>Last attempt {date(s.attempted)} · Last success {date(s.succeeded)} · Failures {s.failures}</p>
     {admin&&<form className="flex flex-wrap items-center gap-4" onSubmit={e=>{
      e.preventDefault()
      const values=new FormData(e.currentTarget)
      void change(db.rpc('intel_configure',{src:s.id,approve:values.has('approved'),active:values.has('active'),interval_minutes:Number(values.get('minutes')??s.minutes),refresh:values.has('refresh')}))
     }}>
      <label><input type="checkbox" name="approved" defaultChecked={s.verified}/> Verified mapping</label>
      {s.method==='steam'&&<>
       <label><input type="checkbox" name="active" defaultChecked={s.enabled}/> Enable ingestion</label>
       <label>Interval in minutes <input className={field} name="minutes" type="number" required min={30} max={10080} defaultValue={s.minutes}/></label>
       <label><input type="checkbox" name="refresh"/> Queue on next eligible cycle</label>
      </>}
      <button className={button} disabled={writing}>Save review</button>
     </form>}
    </div>
   </details>)} </details>
   {admin&&<details className={card+' p-4 text-sm'}><summary className="cursor-pointer">Source scope review · {catalog.exceptions.length} recent exceptions</summary>
    <p className="my-2 text-muted">Withheld from confirmed personalization. Inspect the official evidence before resolving disputes.</p>
    {catalog.exceptions.map(e=><p key={e.article} className="my-2 break-words">{e.title} · {e.reason} · {e.article}</p>)}
   </details>}
   {admin&&<><PatchAdmin/><button onClick={()=>manageAsk(!askAdmin)} aria-expanded={askAdmin}>Ask Intel controls</button>{askAdmin&&<Suspense fallback="Loading controls…"><Ask admin uid={uid} games={catalog.games} following={catalog.following}/></Suspense>}<button aria-expanded={compAdmin} onClick={()=>showComp(!compAdmin)}>Competitive administration</button>{compAdmin&&<Suspense fallback="Loading review…"><Competitive admin games={catalog.games} following={catalog.following} defaults={catalog.defaults} p={catalog.p}/></Suspense>}<button aria-expanded={statsAdmin} onClick={()=>showStats(!statsAdmin)}>Statistical source administration</button>{statsAdmin&&<Suspense fallback="Loading datasets…"><MetaWatch admin games={catalog.games} p={catalog.p} defaults={catalog.defaults} following={catalog.following}/></Suspense>}</>}
   {admin&&<div className={card+' space-y-3 p-4 text-sm'}>
    <div className="flex gap-2"><button className={button} disabled={!auditPage} onClick={()=>auditGo(auditPage-1)}>Newer records</button>
    <button className={button} disabled={catalog.jobs.length<50&&catalog.history.length<50} onClick={()=>auditGo(auditPage+1)}>Older records</button></div>
    <h2>Ingestion jobs</h2>{!catalog.jobs.length&&<p>No jobs yet.</p>}
    {catalog.jobs.map(j=><p key={j.source_id+j.started}>{j.source_id} · {date(j.started)} · {j.failure||(j.finished?'Complete':'Running')} · {j.additions} new · {j.duplicates} duplicates · {j.revisions} revised</p>)}
    <h2>Revision history</h2>{!catalog.history.length&&<p>No revisions yet.</p>}
    {catalog.history.map(h=><p key={h.article_id+h.revision}>{date(h.recorded)} · {h.snapshot.source_id} · v{h.revision} · <SourceLink label={h.snapshot.title} url={h.snapshot.url}/></p>)}
   </div>}
  </>}
 </section>
}
