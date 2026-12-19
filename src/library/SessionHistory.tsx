import {useEffect,useState,useSyncExternalStore} from 'react'
import {desktopBridge as desktop} from '../platform/desktop.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
import type {StudioRecordingFile} from '../studio/types.ts'
import type {PerformanceReceipt} from '../rig/performanceReceipt.ts'
import {secondaryButton as btn,field} from '../styles/ui.ts'
import {compare,exportRows,duration,mediaFor,metrics,receiptFor,summary,type Command,type RecordRow,type Store} from './gaming.ts'
import {SessionWidget,elapsed,panels} from './SessionWidgets.tsx'
import {load} from './LaunchEditor.tsx'
import {catalog} from './shared.ts'
import {intelligence} from '../intel/operations.ts'
import {safeLink} from '../intel/feed.ts'
import {useNavigate} from 'react-router-dom'
import {analysisStatus} from './hub.ts'

const studio=desktop.studio
const line='flex flex-wrap gap-2 items-center'
const muted='text-xs text-muted'
const card='rounded-xl bg-white/5 p-4 space-y-3'
const stamp=(t:number)=>new Date(t).toLocaleString()
const day=(t:number)=>new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,10)
const choices=['Average FPS','1% low FPS','Frame SD ms','Within budget %','CPU %','GPU %','GPU °C','Guard events']
function download(rows:RecordRow[],notes:boolean){
 const a=document.createElement('a')
 const data=exportRows(rows,notes)
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 a.href=url;a.download='APX-tracked-sessions.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function context(r:RecordRow,files:StudioRecordingFile[],receipt?:PerformanceReceipt){
 const events=r.events.filter(e=>!r.omit.includes('media')||!e.text.startsWith('Studio'))
 const started=events.find(e=>e.text==='Studio recording started')?.at
 if(started)for(const file of files){
  if(!file.captureSessionId||file.captureSessionId!==r.capture||file.replayOfSessionId)continue
  for(const offset of file.highlights.slice(0,100)){
   const at=started+offset*1000
   if(Number.isFinite(offset)&&offset>=0&&at<=(r.end??Date.now())&&file.durationSeconds!=null&&offset<=file.durationSeconds)
    events.push({at,text:'Highlight · estimated from recording offset'})
  }
 }
 for(const e of receipt?.events??[])if(e.at>=r.start&&e.at<=(r.end??Date.now()))events.push({at:e.at,text:'Frame Guard · '+e.kind+' · '+e.ms.toFixed(1)+' ms'})
 for(const a of receipt?.actions??[]){
  if(a.attemptedAt)events.push({at:a.attemptedAt,text:a.name+' · '+a.result})
  if(a.restoredAt)events.push({at:a.restoredAt,text:a.name+' · '+a.restoration})
 }
 return events.sort((a,b)=>a.at-b.at).slice(-100)
}
export default function SessionHistory({uid,game='',initial='',blocked,preset='Hybrid',receipts,art,leave}:{
 uid:string;game?:string;initial?:string;blocked:boolean;preset?:string;receipts?:PerformanceReceipt[];art?:string;leave?:()=>void
}){
 const navigate=useNavigate()
 const [data,set]=useState<Store>(),[error,warn]=useState(''),[pick,select]=useState(initial),[search,query]=useState(''),[filter,choose]=useState(game),[date,onDate]=useState(''),[star,stars]=useState(false),[other,versus]=useState('')
 const [notes,includeNotes]=useState(false)
 const [files,media]=useState<StudioRecordingFile[]>([]),[items,history]=useState<PerformanceReceipt[]>([])
 const [brief,patches]=useState<{title:string;url:string;version?:string}[]>([])
 const [visible,show]=useState(!document.hidden)
 const hold=useSyncExternalStore(subscribeWorkspaceActivity,getWorkspaceActivity).length>0||blocked||!visible
 const key='apx.session.sections.'+uid
 const [hidden,hide]=useState<string[]>(()=>{try{const v=JSON.parse(localStorage.getItem(key)??'[]');return Array.isArray(v)?v:[]}catch{return []}})
 const settings=data?.prefs
 const captureKeys=settings?.media?data?.rows.map(r=>r.capture).filter(Boolean).join(','):''
 const receiptKeys=settings?.performance?data?.rows.map(r=>r.rig).filter(Boolean).join(','):''
 const [revision,bump]=useState(0)
 useEffect(()=>{
  const change=()=>show(!document.hidden)
  document.addEventListener('visibilitychange',change)
  const off=studio.onGamingHistory(()=>bump(n=>n+1))
  return ()=>{off();document.removeEventListener('visibilitychange',change)}
 },[])
 useEffect(()=>{
  if(hold)return
  let live=true
  void studio.gamingHistory({action:'list'}).then(s=>{if(live)set(s)}).catch(()=>{if(live)warn('Local history unavailable. Reopen APX and try again.')})
  return ()=>{live=false}
 },[revision,hold])
 useEffect(()=>{
  let live=true
  if(hold||!data)return
  if(receiptKeys&&!game)void studio.receipts().then(s=>{if(live)history(s.items)}).catch(()=>{if(live)history([])})
  if(captureKeys)void studio.getSnapshot().then(s=>{if(live)media(s.recordings)}).catch(()=>{if(live)media([])})
  return ()=>{live=false}
 },[captureKeys,receiptKeys,hold,game,revision])
 async function send(cmd:Command){
  try{warn('');set(await studio.gamingHistory(cmd))}catch{warn('Could not save session changes. Check local storage.')}
 }
 const rows=(data?.rows??[]).filter(r=>(!filter||r.game===filter)&&(!date||day(r.start)===date)&&(!star||r.favorite)&&(r.name+' '+r.note+' '+r.launch).toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.start-a.start)
 const r=rows.find(x=>x.id===pick)??rows[0]
 useEffect(()=>{
  patches([])
  if(hold||!r)return
  let live=true
  void intelligence.cached(uid,'hub-brief/'+r.game)?.then(result=>{
   if(live&&Array.isArray(result))patches(result.filter(x=>x?.authority&&typeof x.title==='string'&&safeLink(x.url)&&Date.parse(x.published)<=r.start&&Number.isFinite(Date.parse(x.retrieved))).slice(0,3))
  }).catch(()=>{})
  return ()=>{live=false}
 },[uid,r?.id,hold])
 if(hold)return <p role="status">Session reports resume when protected activity ends.</p>
 if(!data||!settings)return <p role="status">{error||'Loading private history…'}</p>
 const evidence=settings.performance?receipts??items:[]
 const links=(v:RecordRow)=>settings.media?mediaFor(v,files):[]
 const count=(v:RecordRow)=>links(v).reduce((n,x)=>n+x.highlights.length,0)
 const current=r&&receiptFor(r,evidence),values=current?metrics(current):{}
 const prior=rows.find(x=>x.id===other&&x!==r)
 const comparison=prior&&r?compare(r,prior,evidence):null
 const totals=summary(rows)
 const enabled=(k:string)=>preset!=='Customize'||!hidden.includes(k)
 const picture=art??catalog.find(g=>g.id===r?.game&&g.id!=='fragpunk')?.coverImage
 const edit=(change:Partial<Extract<Command,{action:'edit'}>>)=>void send({action:'edit',id:r.id,...change})
 const gallery=r&&links(r).length>0&&enabled('Studio')?<div className={card}><h4>Studio · matched capture ID</h4>{links(r).map(f=><div key={f.id}>
 <p>{f.replayOfSessionId?'Replay':'Recording'} · {f.name} {f.durationSeconds!=null&&elapsed(f.durationSeconds*1000)} · {f.highlights.length} highlights</p>
 <p className={muted}>{f.localFile?.width&&f.localFile.height?f.localFile.width+' × '+f.localFile.height+' · ':''}{f.verifiedPlayable?'Playback verified':'Playback not verified'} {f.highlights.length>0&&' · Markers (seconds) '+f.highlights.slice(0,20).join(', ')}</p>
 <button className={btn} onClick={()=>edit({omit:'file:'+f.id})}>Unlink file</button></div>)}</div>:null
 const selectRow=(v:RecordRow,play=false)=>{
  if(play){leave?.();navigate('/library?game='+encodeURIComponent(v.game));return}
  select(v.id);versus('')
 }
 return <section className="space-y-4 text-sm" aria-label="Tracked sessions">
 <div className={line}><h3 className="mr-auto text-lg font-semibold">Sessions</h3>
 <label><input type="checkbox" checked={settings.tracking} onChange={e=>void send({action:'privacy',prefs:{...settings,tracking:e.target.checked}})}/> Track games on this PC</label></div>
 {error&&<p role="alert">{error}</p>}
 <details className={card}><summary>Privacy, retention and export</summary>
 <p>Local to this Windows profile. Tracking uses the shared process monitor for registered games. Disabling evidence removes saved links. Other module records and files stay intact.</p>
 {(['media','performance','notify'] as const).map((k,i)=><label key={k} className="block"><input type="checkbox" checked={settings[k]} onChange={e=>void send({action:'privacy',prefs:{...settings,[k]:e.target.checked}})}/> {['Link Studio captures','Link performance receipts','Show dismissible recap notices'][i]}</label>)}
 <label>Keep up to 500 sessions for <select className={field} value={settings.days} onChange={e=>{
  const days=+e.target.value
  if(days<settings.days&&data.rows.some(x=>x.state!=='Active'&&(x.end??x.start)<Date.now()-days*86400000)&&!window.confirm('This will permanently remove older sessions and their notes. Continue?'))return
  void send({action:'privacy',prefs:{...settings,days}})
 }}>{[7,30,90,180,365].map(n=><option key={n} value={n}>{n} days</option>)}</select></label>
 <label><input type="checkbox" checked={notes} onChange={e=>includeNotes(e.target.checked)}/> Include personal notes. Review them before sharing.</label>
 <button className={btn} onClick={()=>download(rows,notes)}>Export filtered history</button></details>
 {preset==='Customize'&&<details><summary>Visible sections and metrics</summary>{['Studio','Timeline','Widgets',...choices].map(k=><label key={k} className="block"><input type="checkbox" checked={enabled(k)} onChange={()=>{
 const next=enabled(k)?[...hidden,k]:hidden.filter(x=>x!==k);hide(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{warn('View preference unavailable')}
 }}/>{k}</label>)}</details>}
 <div className={line}><input className={field} placeholder="Search sessions" aria-label="Search sessions" value={search} onChange={e=>query(e.target.value)}/>
 {!game&&<select className={field} aria-label="Filter sessions by game" value={filter} onChange={e=>choose(e.target.value)}><option value="">All games</option>{[...new Map(data.rows.map(v=>[v.game,v.name]))].map(([id,n])=><option key={id} value={id}>{n}</option>)}</select>}
 <input type="date" className={field} aria-label="Session date" value={date} onChange={e=>onDate(e.target.value)}/>
 <button className={btn} aria-pressed={star} onClick={()=>stars(!star)}>{star?'All sessions':'Favorites'}</button></div>
 {!r?<p>{settings.tracking?'No matching tracked sessions yet.':'Turn on tracking to save future confirmed gameplay. No historical playtime is estimated.'}</p>:<>
 <p>APX tracked · {elapsed(totals.total)} completed · average {elapsed(totals.average)} · 7 days {elapsed(totals.week)} · 30 days {elapsed(totals.month)}</p>
 <p className={muted}>Only time from confirmed detection to observed exit is counted. Sessions interrupted by a restart are excluded.</p>
 <p className={muted}>Most played {totals.top.map(([name,t])=>name+' '+elapsed(t)).join(' · ')||'unavailable'} {settings.media&&' · '+rows.reduce((n,v)=>n+links(v).length,0)+' linked files · '+rows.reduce((n,v)=>n+count(v),0)+' highlights'}</p>
 {enabled('Widgets')&&<details><summary>Activity widgets</summary><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{panels.map(kind=><SessionWidget key={kind} kind={kind} rows={rows} open={selectRow} size={preset==='Casual'?'Expanded':preset==='Competitive'?'Compact':'Standard'} highlights={count} fps={v=>{const receipt=receiptFor(v,evidence);return receipt&&!receipt.partial?receipt.frames?.average:undefined}}/>)}</div></details>}
 <div className="grid gap-3 xl:grid-cols-[220px_1fr]">
 <aside className="max-h-96 space-y-1 overflow-auto">{rows.map(v=><button key={v.id} className={'block w-full rounded-lg p-3 text-left '+(v===r?'bg-rose-500/15':'bg-white/5')} aria-pressed={v===r} onClick={()=>selectRow(v)}>
 {v.favorite?'★ ':''}{v.name}<small className="block">{stamp(v.start)} · {duration(v)==null?v.state:elapsed(duration(v))}</small>
 {receiptFor(v,evidence)?.frames?.average!=null&&<small className="block">{receiptFor(v,evidence)!.frames!.average.toFixed(1)} FPS</small>}
 {settings.media&&<small>{links(v).length} files · {count(v)} highlights</small>}</button>)}</aside>
 <article key={r.id} className="min-w-0 space-y-3">
 <header className="relative isolate overflow-hidden rounded-xl bg-zinc-900 p-5">
 {picture&&<img className="absolute inset-0 -z-10 h-full w-full object-cover opacity-20" loading="lazy" alt="" src={picture}/>}
 <p>{r.state} · {r.source} · {r.named?load(uid,r.game).items.find(x=>x.id===r.named)?.name??'Saved profile':r.launch}</p>
 <h3 className="text-xl font-semibold">{r.name} · {elapsed(duration(r))}</h3><p>{stamp(r.start)}</p>
 <button className={btn} aria-pressed={r.favorite} onClick={()=>edit({favorite:!r.favorite})}>{r.favorite?'★ Favorited':'☆ Favorite session'}</button></header>
 {preset==='Casual'&&gallery}
 {current&&<div className={card}><p>{current.partial?'Partial measurements · comparison restricted':'Performance receipt'} · Restoration {current.restoration}</p>
 <div className={line}>{choices.filter(enabled).filter(k=>values[k]!=null).map(k=><span key={k}>{k} <b>{values[k].toFixed(1)}</b></span>)}</div>
 {!!current.frames?.guard?.total&&<p>Review repeated Frame Guard events against a controlled benchmark before changing settings.</p>}</div>}
 {preset!=='Casual'&&gallery}
 <textarea className={field} aria-label="Private session note" placeholder="Private session note" maxLength={2000} defaultValue={r.note} onBlur={e=>{if(e.target.value!==r.note)edit({note:e.target.value})}}/>
 <details className={card}><summary>Detailed report and associations</summary>
 <p>Launch settings · {r.launch}</p><p className={muted}>Installation {r.installation} · Session {r.id}</p>
 {current&&<><p>Receipt {current.id} · target {current.objective??'unavailable'} · {current.targetMessage}</p>
 {current.actions.map((a,i)=><p key={i}>{a.name} · {a.result} · restoration {a.restoration??'not reported'}</p>)}</>}
 {r.studio&&!r.omit.includes('media')&&<p>Studio · {r.studio}</p>}
 <p>Events use session and capture identities. Highlight times are estimated. A process exit alone cannot distinguish a crash from a normal close.</p>
 {r.rig&&<button className={btn} onClick={()=>edit({omit:'rig'})}>{r.omit.includes('rig')?'Restore receipt link':'Unlink receipt'}</button>}
 {r.capture&&<button className={btn} onClick={()=>edit({omit:'media'})}>{r.omit.includes('media')?'Restore Studio link':'Unlink Studio'}</button>}
 {r.omit.filter(k=>k.startsWith('file:')).map(k=><button key={k} className={btn} onClick={()=>edit({omit:k})}>Restore file link {k.slice(-6)}</button>)}
 {enabled('Timeline')&&<ol>{context(r,links(r),current).map((e,i)=><li key={i}>{stamp(e.at)} · {e.text}</li>)}</ol>}
 {current&&Object.entries(values).map(([k,v])=><p key={k}>{k} · {v.toFixed(2)}</p>)}
 {brief.length>0&&<p>Cached Intel published before play · version applicability unconfirmed</p>}
 {brief.map(a=><a className="block underline" key={a.url} href={safeLink(a.url)} target="_blank" rel="noreferrer">{a.title} {a.version}</a>)}
 <p>{analysisStatus}</p>
 <button className={btn} onClick={()=>{if(window.confirm('Delete this local session and notes? Original module records remain.'))void send({action:'delete',id:r.id})}}>Delete session</button>
 </details>
 {rows.length>1&&<div className={card}><select className={field} aria-label="Compare sessions" value={other} onChange={e=>versus(e.target.value)}><option value="">Compare with…</option>{rows.filter(x=>x!==r).map(x=><option value={x.id} key={x.id}>{x.name} · {stamp(x.start)}</option>)}</select>
 {prior&&comparison&&<><p>Current duration {elapsed(duration(r))} · reference {elapsed(duration(prior))}</p>
 <p>{comparison.issues.length?'Performance comparison unavailable · '+comparison.issues.join(', '):'Current minus reference · uncontrolled gameplay, no causal conclusions'}</p>
 {comparison.delta?.map(([k,v])=><p key={k}>{k} {v>0?'+':''}{v.toFixed(2)}</p>)}</>}</div>}
 </article></div></>}
 </section>
}
