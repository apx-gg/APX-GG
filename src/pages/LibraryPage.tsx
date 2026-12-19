import {useDiscovery,consent,refreshDiscovery,statusText} from '../library/AutomaticDiscovery.tsx'
import {titleId,needsReview} from '../library/discovery.ts'
import {Play,useActivity,confirmedTime} from '../library/Play.tsx'
import {useSearchParams} from 'react-router-dom'
import {hubUrl} from '../library/hub.ts'
import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {Star,ArrowUpRight,Ellipsis,SlidersHorizontal,Search,FolderPlus,ListFilter,ArrowDownWideNarrow,LayoutGrid,List} from 'lucide-react'
import {useAuth} from '../context/AuthContext.tsx'
import {desktopBridge as desktop} from '../platform/desktop.ts'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {getWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {loadProfileGames,loadSocialOverview,type PlayerProfile} from '../services/social.ts'
import {primaryButton as primary,secondaryButton as btn,field} from '../styles/ui.ts'
import {available} from '../intel/release.ts'
import {AskEntry} from '../intel/AskEntry.tsx'
import {catalog,quickScan} from '../library/shared.ts'
import {candidate,defaults,identify,installationState,key,label,library,locationKey,mediaGame,normalize,readDevice,readPrefs,register,type Entry,type Preferences} from '../library/registry.ts'
import type {InstalledRigGame,RigGameDiscoveryResult} from '../rig/installedGames.ts'
import type {StudioRigSnapshot,StudioRecordingFile} from '../studio/types.ts'
const SessionHistory=lazy(()=>import('../library/SessionHistory.tsx'))
const GameHub=lazy(()=>import('../library/GameHub.tsx'))
type Row=ReturnType<typeof library>[number]
const box='rounded-2xl border border-white/10 bg-[#19191d] p-4 space-y-3'
const studio=desktop.studio
const date=(n:number)=>new Date(n).toLocaleString()
const info=(row:Row)=>catalog.find(g=>g.id===row.id)
// The bundled FragPunk thumbnail is for a different game.
const cover=(row:Row)=>row.id==='fragpunk'?undefined:info(row)?.coverImage

import {Art,Sheet,Sections,readDisplay,initial,type Display} from '../library/LibraryVisuals.tsx'
import {preferred,adapter,running} from '../library/launch.ts'
function preferredKey(uid:string,id:string){
 try{return localStorage.getItem(key(uid,true)+'.preferred.'+id)??''}catch{return ''}
}
export default function LibraryPage(){
 const {user}=useAuth()
 return user?<Workspace key={user.id} uid={user.id}/>:<p>Sign in to open your game library.</p>
}
export function Workspace({uid}:{uid:string}){
 const [params,route]=useSearchParams()
 const [waiting,wait]=useState(true)
 const policy=useResourcePolicy()
 const launches=useActivity()
 const [error,warn]=useState(''),[message,say]=useState(''),[busy,work]=useState(''),[panel,show]=useState('')
 const [prefs,set]=useState(()=>{try{return readPrefs(localStorage.getItem(key(uid)))}catch{return readPrefs(null)}})
 const [device,local]=useState(()=>{try{return readDevice(localStorage.getItem(key(uid,true)))}catch{return readDevice(null)}})
 const [rig,update]=useState<StudioRigSnapshot>(),[files,media]=useState<StudioRecordingFile[]>([]),[social,friends]=useState<PlayerProfile[]>([]),[selected,select]=useState<string[]>([])
 const [scan,result]=useState<RigGameDiscoveryResult>(),[choices,review]=useState<InstalledRigGame[]>([]),[index,pick]=useState(0),[exe,path]=useState(''),[name,title]=useState(''),[binding,bind]=useState('')
 const [query,search]=useState(''),[filter,limit]=useState('Installed'),[focus,open]=useState(''),[page,go]=useState(0),[group,rename]=useState(''),[only,restrict]=useState(true)
 const [point,anchor]=useState({x:0,y:0})
 const displayKey=key(uid,true)+'.display'
 const [display,setDisplay]=useState(()=>readDisplay(displayKey))
 function saveDisplay(next:Display){
  setDisplay(next)
  try{localStorage.setItem(displayKey,JSON.stringify(next))}catch{warn('Unable to save view options.')}
 }
 const [steamId,steamInput]=useState('')
 const [art,paint]=useState<Record<string,string>>({})
 const alive=useRef(true),deep=useRef(false)
 useEffect(()=>{
  alive.current=true
  let live=true
  const failure=()=>{if(live)warn('Some device or profile information is unavailable. Saved games are still shown.')}
  void Promise.allSettled([desktop.isAvailable?studio.getRig().then(x=>{if(live)update(x)}).catch(failure):null,
   loadProfileGames(uid).then(rows=>{if(live)select(rows.map(r=>r.game_id))}).catch(failure)]).then(()=>{if(live)wait(false)})
  const off=desktop.isAvailable?studio.onRigGameScanProgress(p=>{if(deep.current&&live)say((p.paused?'Paused · ':'')+p.directories+' / '+p.maximum+' folders · '+p.candidates+' candidates')}):undefined
  return ()=>{live=false;alive.current=false;off?.();if(deep.current)void studio.cancelRigGameDeepScan().catch(()=>{})}
 },[uid])
 const auto=useDiscovery()
 const profileKeys=Object.keys(auto.registered).sort().join(',')
 const checking=auto.phase==='checking'||auto.phase==='initial'
 useEffect(()=>{
  if(!desktop.isAvailable||!profileKeys)return
  let live=true
  void studio.getRig().then(x=>{if(live)update(x)}).catch(()=>{if(live)warn('Could not refresh My Rig profiles.')})
  return ()=>{live=false}
 },[profileKeys])
 const checked=auto.prefs?.automaticQuickScan?{...scan?.registered,...auto.registered}:scan?.registered??{}
 const profiles=rig?.settings.rigGameProfiles??[],v=prefs.view
 const queue=auto.review.filter(g=>needsReview(g,profiles))
 const rows=library(catalog,profiles,prefs,device,selected,rig?.gameBoost?.sessions??[])
 const discovered=new Set<string>()
 for(const g of auto.games){
  const id=rows.find(r=>r.profiles.some(p=>p.launcherAssociations?.some(a=>g.launchers.some(b=>a.launcher===b.launcher&&a.id===b.id))))?.id??titleId(g)
  discovered.add(id)
  if(!rows.some(r=>r.id===id))rows.push({id,name:g.name,profiles:[],played:0})
 }
 if(filter==='All'||filter==='Uninstalled / unknown'){
  for(const g of catalog)if(!rows.some(r=>r.id===g.id))rows.push({id:g.id,name:g.name,profiles:[],played:0})
 }
 for(const row of rows)row.played=confirmedTime(row,launches.history)
 const item=(r:Row):Entry=>prefs.items[r.id]??{name:r.name,added:0}
 function save(p:Preferences){
  try{const next=readPrefs(JSON.stringify(p));localStorage.setItem(key(uid),JSON.stringify(next));set(next)}
  catch{warn('Cannot save library preferences. Check local storage.')}
 }
 function store(d:typeof device){
  try{localStorage.setItem(key(uid,true),JSON.stringify(d));local(d)}catch{warn('Device associations could not be saved.')}
 }
 function change(r:Pick<Row,'id'|'name'>,patch:Partial<Entry>){
  save({...prefs,items:{...prefs.items,[r.id]:{...(prefs.items[r.id]??{name:r.name,added:Date.now()}),...patch}}})
 }
 function view(patch:Partial<typeof v>){save({...prefs,view:{...v,...patch}});go(0)}
 const blocked=policy.game||!policy.optional||policy.profile==='Gaming Priority'||policy.profile==='Low Resource'
 async function run(action:string,fn:()=>Promise<void>){
  if(busy)return
  warn('');say('');work(action)
  try{await fn()}catch{warn('Action unavailable. Check local access, duplicate registrations and protected workloads.')}finally{if(alive.current)work('')}
 }
 const current=choices[index]
 function choose(list:InstalledRigGame[],i=0){
  review(list);pick(i)
  const g=list[i]
  title(g?.name??'');path(g?.executableCandidates[0]?.path??'')
  bind(g?identify(catalog,g.name,g.launchers)??'':'')
 }
 async function discover(mode:string){
  if(blocked||getWorkspaceActivity().length||document.hidden)throw Error()
  let list:InstalledRigGame[]=[]
  if(mode==='Quick'){
   const data=await quickScan();result(data);list=data.games.filter(g=>needsReview(g,profiles))
   const verified={...device.verified}
   for(const p of profiles)if(data.registered?.[p.id])verified[locationKey(p)]=data.scannedAt
   store({...device,verified})
  }else if(mode==='Deep'){
   deep.current=true
   try{list=await studio.deepScanRigGameFolder()}finally{deep.current=false}
  }else list=(await studio.pickRigGameExecutables()).map(candidate)
  if(alive.current){choose(list);say(list.length+' candidates · review before registering.');show('Add')}
 }
 async function confirm(){
  if(!current||!alive.current||blocked)return
  const fresh=await studio.getRig(true)
  if(!alive.current||fresh.captureBusy||fresh.workloads.length)throw Error()
  const prior=fresh.settings.rigGameProfiles
  const known=catalog.find(x=>x.id===binding)??rows.find(x=>x.id===binding)
  const profile=register(current,known?.name??name,exe,prior)
  const id=known?.id??identify(catalog,name,current.launchers)??rows.find(r=>normalize(r.name)===normalize(name))?.id??profile.id
  profile.libraryGameId=id
  const settings=await studio.updateSettings({rigGameProfiles:[...prior,profile]})
  if(!settings.rigGameProfiles.some(p=>p.id===profile.id))throw Error()
  update({...fresh,settings})
  store({...device,bindings:{...device.bindings,[profile.id]:id},methods:{...device.methods,[profile.id]:current.source}})
  change({id,name:profile.name},{})
  open(id);limit('All');choose(choices.filter(g=>g!==current));say('Registered with My Rig. Run Quick Scan to check file availability.')
 }
 const artwork=(r:Row)=>{
  let image=art[r.id]
  try{image??=localStorage.getItem(key(uid,true)+'.art.'+r.id)??''}catch{}
  return image&&image.length<=3000000&&/^data:image\/(png|jpeg|webp);base64,/i.test(image)?image:undefined
 }
 async function customize(r:Row){
  await run('Artwork',async()=>{
    const img=await studio.pickRigGameArtwork()
    if(img&&/^data:image\/(png|jpeg|webp);base64,/i.test(img)&&img.length<=3000000){
      localStorage.setItem(key(uid,true)+'.art.'+r.id,img)
      paint({[r.id]:img})
    }
  })
 }
 const installed=(r:Row)=>discovered.has(r.id)||r.profiles.some(p=>['present','previous'].includes(installationState(p,device,checked)))
 const status=(r:Row)=>discovered.has(r.id)&&!r.profiles.length?'Installed · launch unavailable':r.profiles.some(p=>checked[p.id])?'Installed · file present':installed(r)?'Last seen installed':r.profiles.length?'Registered · unavailable or unchecked':'No known installation'
 const recent=rows.filter(r=>r.played&&!item(r).hidden).sort((a,b)=>b.played-a.played)
 const visible=rows.filter(r=>!item(r).hidden)
 const hero=rows.find(r=>r.id===focus)??visible.find(r=>r.id===v.featured)??recent.find(installed)??visible.find(r=>installed(r)&&item(r).favorite)??visible.find(installed)??visible[0]
 const filtered=rows.filter(r=>!!item(r).hidden===(filter==='Hidden')&&
  (filter==='Collections'?prefs.groups.some(g=>g.ids.includes(r.id)):filter==='Favorites'?item(r).favorite:filter==='Installed'?installed(r):filter==='Uninstalled / unknown'?!installed(r):filter==='Profile'?selected.includes(r.id):filter.startsWith('#')?prefs.groups.find(g=>'#'+g.name===filter)?.ids.includes(r.id):true)&&
  normalize([r.name,...info(r)?.aliases??[],...item(r).tags??[]].join(' ')).includes(normalize(query)))
 filtered.sort((a,b)=>(v.sort==='Recent'?b.played-a.played:v.sort==='Added'?item(b).added-item(a).added:v.sort==='Favorites'?Number(!!item(b).favorite)-Number(!!item(a).favorite):0)||a.name.localeCompare(b.name))
 const linked=files.filter(f=>mediaGame(f,device)===hero?.id)
 const action=(m:string)=>()=>void run(m,()=>discover(m))
 function enter(id:string){open(id);route({game:id})}
 useEffect(()=>{if(page>0&&page*32>=filtered.length)go(0)},[page,filtered.length])
 const recap=params.get('recap')
 useEffect(()=>{if(recap&&desktop.isAvailable)show('Sessions')},[recap])
 const requested=params.get('game')
 if(requested!==null){
  const row=rows.find(r=>r.id===requested&&hubUrl(r.id)!=='/library')
  if(!row)return waiting||(desktop.isAvailable&&checking)?<p role="status">Loading game…</p>:<section className={box}>Game unavailable in this library. <button className={btn} onClick={()=>route({})}>Back to Library</button></section>
  const id=row.id
  return <Suspense fallback={<p role="status">Loading Game Hub…</p>}>
   {(error||launches.error)&&<p role="alert">{error||launches.error}</p>}
   <GameHub key={id} uid={uid} row={row} rig={rig} status={status(row)} image={artwork(row)||row.profiles.find(p=>p.artworkDataUrl)?.artworkDataUrl||cover(row)}
    checked={checked} service={launches} device={device} store={store} prefs={prefs} save={save} blocked={blocked}
    favorite={()=>change(row,{favorite:!item(row).favorite})} back={add=>{open(id);route({});if(add)show('Add')}}
    art={clear=>void run('Artwork',async()=>{
     const k=key(uid,true)+'.art.'+id
     if(clear){localStorage.removeItem(k);paint({});return}
     const img=await studio.pickRigGameArtwork()
     if(img&&/^data:image\/(png|jpeg|webp);base64,/i.test(img)&&img.length<=3000000){localStorage.setItem(k,img);paint({[id]:img})}
    })}/>
  </Suspense>
 }
 const options=[...catalog,...rows.filter(r=>!info(r))]
 const count=visible.filter(installed).length
 const close=()=>{show('');say('');if(recap)route({},{replace:true})}
 const favorite=(r:Row)=><button className="gl-icon" title="Favorite" aria-label={'Favorite '+r.name} aria-pressed={!!item(r).favorite} onClick={()=>change(r,{favorite:!item(r).favorite})}><Star size={17} fill={item(r).favorite?'currentColor':'none'}/></button>
 const context=(r:Row,x:number,y:number)=>{open(r.id);anchor({x,y});show('Menu')}
 const more=(r:Row)=><button className="gl-icon" aria-label={'Options for '+r.name} aria-haspopup="dialog" onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();context(r,rect.left,rect.bottom+4)}}><Ellipsis size={19}/></button>
 const pictures=new Map<string,string|undefined>()
 function picture(r:Row){
  if(!display.art)return
  if(!pictures.has(r.id))pictures.set(r.id,artwork(r)||r.profiles.find(p=>p.artworkDataUrl)?.artworkDataUrl||cover(r))
  return pictures.get(r.id)
 }
 const playing=(r:Row)=>launches.history.some(e=>running(e.state)&&r.profiles.some(p=>p.id===e.profile&&locationKey(p)===e.installation))
 const state=(r:Row)=>playing(r)?'Playing':installed(r)?r.profiles.some(p=>checked[p.id])||discovered.has(r.id)?'Installed':'Last seen installed':r.profiles.length?'Check installation':'Not installed'
 const play=(r:Row)=><Play key={r.id} row={r} uid={uid} service={launches} checked={checked}/>
 function tile(r:Row){
  return <article key={r.id} data-selected={focus===r.id} className="gl-tile" onContextMenu={e=>{e.preventDefault();context(r,e.clientX,e.clientY)}}>
   <button className="gl-select" aria-label={'Select '+r.name} aria-pressed={focus===r.id} onClick={()=>open(r.id)}
    onKeyDown={e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();const rect=e.currentTarget.getBoundingClientRect();context(r,rect.left,rect.top)}}}>
    <Art image={picture(r)} name={r.name}/><span className="gl-caption"><strong>{r.name}</strong><small>{state(r)}{v.info&&r.played>0?' · '+new Date(r.played).toLocaleDateString():''}</small></span>
   </button>
   <div className="gl-corner">{favorite(r)}{more(r)}</div>
   <div className="gl-overlay">{play(r)}<button className="gl-icon" title="Open Game Hub" aria-label={'Game Hub for '+r.name} onClick={()=>enter(r.id)}><ArrowUpRight size={18}/></button></div>
  </article>
 }
 const tabs=['Installed','All','Favorites','Collections']
 const switchTo=(f:string)=>{limit(f);go(0);open('')}
 const sliced=filtered.slice(page*32,page*32+32)
 function shelf(title:string,games:Row[]){
  if(!games.length)return null
  return <section className="gl-shelf" key={title}><h2>{title} <small>{games.length}</small></h2><div className="gl-grid">{games.map(tile)}</div></section>
 }
 const groups=(games:Row[])=>prefs.groups.map(g=>shelf(g.name,games.filter(r=>g.ids.includes(r.id))))
 const overview=filter==='Installed'&&!query
 const mainTitle=filter==='All'?'All games':filter==='Installed'?'Installed games':filter.replace(/^#/,'')
 const selectedProfile=hero&&preferred(hero.profiles,preferredKey(uid,hero.id))
 const alerts=<>{launches.error&&<p role="alert">{launches.error}</p>}{error&&<p role="alert">{error}</p>}{(busy||message)&&<p role="status">{busy} {message}</p>}</>
 return <main className="gl" data-layout={v.layout} data-size={v.size} data-dense={v.density==='Dense'} data-motion={policy.animations&&!policy.game}>
 <header className="gl-top">
 <div><h1>Game Library</h1><div className="gl-status"><span>{count} installed</span>
 {desktop.isAvailable&&<span role="status">{blocked?'Checks paused':statusText(auto)}</span>}
 {!!queue.length&&<button onClick={()=>{choose(queue);show('Add')}}>{queue.length} to review</button>}</div></div>
 <label className="gl-search"><Search size={16}/><input placeholder="Search games and tags" aria-label="Search games" value={query} onChange={e=>{search(e.target.value);go(0)}}/></label>
 {desktop.isAvailable&&<button className="gl-tool" onClick={()=>show('Sessions')}>Sessions</button>}
 <button className="gl-tool" title="Manage collections" onClick={()=>show('Collections')}><FolderPlus size={16}/>Collections</button>
 <button className="gl-tool" aria-label="Customize" title="View options" onClick={()=>show('Customize')}><SlidersHorizontal size={16}/>View</button>
 <button className="gl-icon" aria-label="Manage" title="Manage library" onClick={()=>show('Add')}><Ellipsis size={20}/></button>
 </header>
 {!panel&&alerts}
 {hero&&display.banner&&filter!=='Hidden'&&<section className="gl-banner" data-title={hero.id} aria-label="Featured game" onContextMenu={e=>{e.preventDefault();context(hero,e.clientX,e.clientY)}}>
 <Art image={picture(hero)} name={hero.name} banner/>
 <div className="gl-copy"><div className="gl-eyebrow"><i/>{focus&&focus!==v.featured?'Selected':'Featured game'}</div>
 <h2>{hero.name}</h2><p>{state(hero)}{hero.played>0?' · Last played '+date(hero.played):''}</p>
 <div className="gl-actions">{play(hero)}<button className="gl-hub" aria-label="Open Game Hub" onClick={()=>enter(hero.id)}>Game Hub <ArrowUpRight size={16}/></button>{favorite(hero)}{more(hero)}</div></div></section>}
 <nav className="gl-tabs" aria-label="Library filters">{tabs.map(f=><button key={f} aria-pressed={filter===f} onClick={()=>switchTo(f)}>{f==='All'?'All Games':f}</button>)}
 <div className="gl-tools">
 {!tabs.includes(filter)&&<button onClick={()=>switchTo('Installed')}>{mainTitle} ×</button>}
 <label title="More filters"><ListFilter size={16}/><select aria-label="Filter" value={filter} onChange={e=>switchTo(e.target.value)}>{[...tabs,'Uninstalled / unknown','Profile','Hidden',...prefs.groups.map(g=>'#'+g.name)].map(f=><option key={f}>{f}</option>)}</select></label>
 <label><ArrowDownWideNarrow size={16}/><select aria-label="Sort" value={v.sort} onChange={e=>view({sort:e.target.value})}>{['Title','Recent','Added','Favorites'].map(x=><option key={x}>{x}</option>)}</select></label>
 <button aria-label={v.layout==='Grid'?'List view':'Grid view'} onClick={()=>view({layout:v.layout==='Grid'?'List':'Grid'})}>{v.layout==='Grid'?<List size={18}/>:<LayoutGrid size={17}/>}</button>
 </div></nav>
 {filter==='Collections'?groups(sliced):overview?display.order.map(s=>display.hidden.includes(s)?null:
 s==='Recently played'?shelf(s,recent.filter(r=>sliced.includes(r)).slice(0,6)):
 s==='Installed games'?shelf(s,sliced):s==='Favorites'?shelf(s,sliced.filter(r=>item(r).favorite)):groups(sliced)):shelf(mainTitle,sliced)}
 {overview&&display.hidden.includes('Installed games')&&<button className="gl-tool" onClick={()=>show('Customize')}>Installed section hidden · View options</button>}
 {filter==='Collections'&&!sliced.some(r=>prefs.groups.some(g=>g.ids.includes(r.id)))&&<button className="gl-tool" onClick={()=>show('Collections')}>Manage collections</button>}
 {!filtered.length&&filter!=='Collections'&&<div className="gl-empty" role="status">{overview&&desktop.isAvailable&&(checking||waiting)?<><div className="gl-loading"/><p>Discovering your games…</p></>:overview&&desktop.isAvailable?<><p>{auto.phase==='ready'?'No installed games detected yet. APX will continue checking for new installations.':statusText(auto)}</p><button onClick={()=>show('Add')}>Discovery settings</button></>:<p>No matching games. Try another filter.</p>}</div>}
 {page>0&&<button className="gl-tool" onClick={()=>go(page-1)}>Previous</button>} {filtered.length>(page+1)*32&&<button className="gl-tool" onClick={()=>go(page+1)}>Next</button>}
 {panel==='Menu'&&hero&&<Sheet title={'Options for '+hero.name} close={close} point={point}>
 <button onClick={()=>{close();enter(hero.id)}}>Open Game Hub</button>
 <button onClick={()=>{change(hero,{favorite:!item(hero).favorite});close()}}>{item(hero).favorite?'Remove favorite':'Favorite'}</button>
 <button onClick={()=>show('Collections')}>Add to collection</button>
 <button onClick={()=>{view({featured:hero.id});saveDisplay({...display,banner:true});close()}}>Feature game</button>
 {desktop.isAvailable&&<button onClick={()=>{close();void customize(hero)}}>Customize artwork</button>}
 <hr/><button onClick={()=>{close();route({game:hero.id,hub:'Settings'})}}>Launch profile</button>
 {desktop.isAvailable&&selectedProfile&&<button onClick={()=>{close();void run('Folder',()=>studio.showInstallation(selectedProfile.id))}}>Open installation location</button>}
 {selectedProfile&&adapter(selectedProfile)==='steam'&&<button onClick={()=>{close();void launches.submit(selectedProfile,'client')}}>Open Steam</button>}
 <button onClick={()=>show('Install')}>Manage installations</button>
 <hr/><button onClick={()=>{change(hero,{hidden:!item(hero).hidden});open('');close()}}>{item(hero).hidden?'Unhide':'Hide game'}</button>
 </Sheet>}
 {panel&&panel!=='Menu'&&<Sheet key={panel} title={panel==='Install'?hero?.name+' · Manage installations':panel==='Add'?'Manage library':panel==='Customize'?'View options':panel} close={close}>
 {alerts}
 {panel==='Sessions'&&<Suspense fallback={<p>Loading sessions…</p>}><SessionHistory uid={uid} blocked={blocked} initial={recap??''} leave={close}/></Suspense>}
 {busy==='Deep'&&<button className={btn} onClick={()=>void studio.cancelRigGameDeepScan()}>Cancel scan</button>}
 {panel==='Add'&&<section className={box}>
 {desktop.isAvailable&&<div className="my-3 flex flex-wrap items-center gap-3">
 <label><input type="checkbox" disabled={auto.saving} checked={!!auto.prefs?.automaticQuickScan} onChange={e=>void consent(e.target.checked)}/> Automatically find installed games on this PC</label>
 <button className={btn} disabled={!!busy||blocked||auto.phase==='checking'} onClick={auto.prefs?.automaticQuickScan?()=>void refreshDiscovery(true):action('Quick')}>Scan for Games</button>
 <Link to="/my-rig">Discovery settings in My Rig</Link></div>}
 <select aria-label="Catalog game" className={field} value="" onChange={e=>{const g=catalog.find(x=>x.id===e.target.value);if(g){change(g,{hidden:false});open(g.id);limit("All")}}}><option value="">Choose a game without registering an installation</option>{catalog.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
 <form className="flex flex-wrap gap-2" onSubmit={e=>{
  e.preventDefault()
  const g=catalog.find(g=>g.steam===steamId)
  if(!g){warn('Unknown Steam ID. Choose a local executable to register another title.');return}
  change(g,{hidden:false});open(g.id);warn('');say('Added '+g.name+' by Steam ID. Installation not verified.')
 }}><input aria-label="Steam app ID" inputMode="numeric" pattern="[1-9][0-9]{0,11}" required className={field+' max-w-xs'} value={steamId} placeholder="Known Steam app ID" onChange={e=>steamInput(e.target.value)}/><button className={btn}>Add by Steam ID</button></form>
 {desktop.isAvailable?<><div className="flex flex-wrap gap-2">{['Quick','Deep','Manual'].map(m=><button className={btn} disabled={!!busy||blocked} key={m} onClick={action(m)}>{m==='Manual'?'Choose executable':m+' Scan'}</button>)}</div>
 <p className="text-sm text-muted">Quick checks enabled launcher metadata and registered files. Deep checks only selected folders. Configure providers and bounds in My Rig. Files are never launched.</p>
 {scan&&<details><summary>Launcher coverage</summary>{scan.adapters.map(a=><p key={a.launcher}>{a.launcher} · {a.support} · {a.reason}</p>)}</details>}
 {current&&<div className="grid gap-3"><select className={field} aria-label="Scan results" value={index} onChange={e=>choose(choices,+e.target.value)}>{choices.map((g,i)=><option key={i} value={i}>{g.name} · {g.launcher} · {g.confidence}</option>)}</select>
 <p className="break-all text-xs">Private location · {current.installPath}</p>
 <select className={field} aria-label="Link identity" value={binding} onChange={e=>bind(e.target.value)}><option value="">Custom title</option>{options.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
 {!binding&&<input aria-label="Game title" className={field} value={name} maxLength={80} onChange={e=>title(e.target.value)}/>}
 {exe?<><select aria-label="Gameplay executable" className={field} value={exe} onChange={e=>path(e.target.value)}>{current.executableCandidates.map(c=><option key={c.path}>{c.path}</option>)}</select>
 <button disabled={!!busy||blocked||(!binding&&!label(name))} className={primary} onClick={()=>void run('Registering',confirm)}>Confirm identity and register in My Rig</button></>:<p>No supported executable detected. Choose the game executable manually.</p>}
 <p>User confirmation associates the file with this game. It does not verify ownership or approve optimizations.</p></div>}</>:<p>Use APX Desktop for installation discovery.</p>}</section>}
 {panel==='Customize'&&<section className={box}><div className="flex flex-wrap gap-2">{['Competitive','Casual','Hybrid','Customize'].map(x=><button className={btn} key={x} onClick={()=>x==='Customize'?say('Choose your preferred card and layout settings.'):view({layout:x==='Competitive'?'List':'Grid',size:x==='Competitive'?'Compact':x==='Casual'?'Expanded':'Standard'})}>{x}</button>)}</div>
 <div className="flex flex-wrap gap-3">{(['density','size'] as const).map(k=><label key={k}>{k}<select className={field} value={v[k]} onChange={e=>view({[k]:e.target.value})}>{(k==='size'?['Compact','Standard','Expanded']:['Roomy','Dense']).map(x=><option key={x} value={x}>{x==="Expanded"?"Large":x}</option>)}</select></label>)}
 <label><input type="checkbox" checked={v.info} onChange={e=>view({info:e.target.checked})}/> Show card details</label><button className={btn} onClick={()=>{view(defaults);saveDisplay(initial)}}>Restore defaults</button></div>
 <label><input type="checkbox" checked={display.banner} onChange={e=>saveDisplay({...display,banner:e.target.checked})}/> Show featured banner</label>
 <label><input type="checkbox" checked={display.art} onChange={e=>saveDisplay({...display,art:e.target.checked})}/> Use game artwork</label>
 <Sections value={display} save={saveDisplay}/></section>}
 {panel==='Collections'&&<section className={box}><input className={field} placeholder="Collection name" aria-label="Collection name" value={group} maxLength={60} onChange={e=>rename(e.target.value)}/>
 <button className={btn} disabled={!label(group)||prefs.groups.some(g=>g.name===group.trim())||prefs.groups.length>=60} onClick={()=>{save({...prefs,groups:[...prefs.groups,{name:group.trim(),ids:[]}]});rename('')}}>Create collection</button>
 {prefs.groups.map((g,i)=><div className="flex flex-wrap items-center gap-2" key={g.name}><strong>{g.name}</strong>
 {hero&&<button className={btn} onClick={()=>save({...prefs,groups:prefs.groups.map(x=>x===g?{...x,ids:x.ids.includes(hero.id)?x.ids.filter(id=>id!==hero.id):[...x.ids,hero.id]}:x)})}>{g.ids.includes(hero.id)?'Remove':'Add'} {hero.name}</button>}
 <button className={btn} disabled={!label(group)||prefs.groups.some(x=>x.name===group.trim())} onClick={()=>{save({...prefs,groups:prefs.groups.map(x=>x===g?{...g,name:group.trim()}:x)});limit('All');rename('')}}>Rename to input</button>
 <button disabled={!i} className={btn} onClick={()=>{const groups=[...prefs.groups];groups.splice(i,1);groups.splice(i-1,0,g);save({...prefs,groups})}}>Move up</button>
 <button className={btn} onClick={()=>{save({...prefs,groups:prefs.groups.filter(x=>x!==g)});limit('All')}}>Delete collection</button></div>)}</section>}
 {hero&&panel==='Install'&&<section className={box}> <Play key={hero.id} row={hero} uid={uid} service={launches} details checked={checked} rediscover={()=>show('Add')}/>
 <p>{status(hero)} · {hero.profiles.length} Rig profiles {selected.includes(hero.id)&&' · On your profile'} {info(hero)?.publisher&&' · '+info(hero)?.publisher}</p>
 <div className="flex flex-wrap gap-2"><button className={btn} onClick={()=>view({featured:hero.id})}>Feature game</button>
 <button className={btn} onClick={()=>{change(hero,{hidden:!item(hero).hidden});open('');close()}}>{item(hero).hidden?'Unhide':'Hide'}</button>
 {desktop.isAvailable&&<button className={btn} onClick={()=>void run('Artwork',async()=>{const img=await studio.pickRigGameArtwork();if(img&&/^data:image\/(png|jpeg|webp);base64,/i.test(img)&&img.length<=3000000){localStorage.setItem(key(uid,true)+'.art.'+hero.id,img);paint({[hero.id]:img})}})}>Custom artwork</button>}
 {desktop.isAvailable&&<Link className={btn} to="/my-rig">My Rig</Link>}
 {info(hero)?.intel?<>{['All Intel','Patch Notes','For You',...(available('meta')?['Meta Watch']:[]),...(available('competitive')?['Competitive']:[])].map(s=><Link key={s} className={btn} to="/intel" state={{libraryGame:hero.id,librarySection:s}}>{s}</Link>)}{available('ask')&&<AskEntry seed={{game:hero.id}}/>}</>:<span>Intel unavailable</span>}
 <button className={btn} onClick={()=>void run('Friends',async()=>friends((await loadSocialOverview(uid)).friends))}>Check shared interests</button></div>
 {info(hero)?.intel&&<p className="text-xs text-muted">Intel links open coverage checks. Live data depends on approved sources. For You uses your followed games.</p>}
 {social.filter(f=>f.games.some(g=>g.game_id===hero.id)).map(f=><span key={f.id}>{f.display_name} </span>)}
 <details><summary>Installations and tags</summary>
 {hero.profiles.map(p=><p key={p.id} className="break-all">{device.bindings[p.id]?'User confirmed · ':'Rig profile · '}{p.launcherAssociations?.map(a=>a.launcher+' '+a.id).join(', ')||'Manual'} · {device.methods[p.id]??'Rig registration'} · {p.primaryExecutablePath??p.installationDirectory??'Location unavailable'} · {checked[p.id]===false?'File unavailable · ':''}{checked[p.id]?'File present':device.verified[locationKey(p)]?'Last verified '+date(device.verified[locationKey(p)]):'File unchecked'}</p>)}
 <input className={field} key={hero.id} aria-label="Tags separated by commas" placeholder="Tags separated by commas" defaultValue={item(hero).tags?.join(', ')} onBlur={e=>change(hero,{tags:e.target.value.split(',').map(s=>s.trim()).filter(label).slice(0,12)})}/></details>
 {desktop.isAvailable&&<details><summary>Studio associations</summary>
 <button className={btn} disabled={!!busy||blocked} onClick={()=>void run('Studio',async()=>media((await studio.getSnapshot()).recordings.filter(f=>f.status==='ready')))}>Load local recordings</button>
 {!!files.length&&<><p>{linked.filter(f=>!f.replayOfSessionId).length} recordings · {linked.filter(f=>f.replayOfSessionId).length} replay clips</p><label><input type="checkbox" checked={only} onChange={e=>restrict(e.target.checked)}/> Only this game</label>
 <div className="max-h-60 overflow-auto">{(only?linked:files).map(f=><p key={f.id}>{f.name} <button className={btn} onClick={()=>store({...device,media:{...device.media,[f.id]:mediaGame(f,device)===hero.id?'none':hero.id}})}>{mediaGame(f,device)===hero.id?'Unlink':'Link to '+hero.name}</button></p>)}</div></>}</details>}</section>}
 </Sheet>}
 </main>
}
