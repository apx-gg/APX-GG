import {useDiscovery,consent,refreshDiscovery,statusText} from '../library/AutomaticDiscovery.tsx'
import {titleId,needsReview} from '../library/discovery.ts'
import {Play,useActivity,confirmedTime} from '../library/Play.tsx'
import {useSearchParams} from 'react-router-dom'
import {hubUrl} from '../library/hub.ts'
import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {Gamepad2,Star} from 'lucide-react'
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
const GameHub=lazy(()=>import('../library/GameHub.tsx'))
type Row=ReturnType<typeof library>[number]
const box='rounded-2xl border border-white/10 bg-[#19191d] p-4 space-y-3'
const studio=desktop.studio
const date=(n:number)=>new Date(n).toLocaleString()
const info=(row:Row)=>catalog.find(g=>g.id===row.id)
function GameTile({row,view,status,art,favorite,open,toggle,children}:{children:React.ReactNode;row:Row;view:Preferences['view'];status:string;art?:string;favorite:boolean;open:()=>void;toggle:()=>void}){
 const image=art||row.profiles.find(x=>x.artworkDataUrl)?.artworkDataUrl||info(row)?.coverImage
 const list=view.layout==='List'
 return <article className="relative overflow-hidden rounded-xl border border-line bg-card hover:border-accent/60">
 <button onClick={open} className={'w-full text-left '+(list?'flex items-center':'block')}>
 <div className={'grid shrink-0 place-items-center bg-black/30 '+(list?'h-24 w-24':view.size==='Compact'?'h-20':view.size==='Expanded'?'h-52':'h-36')}>
 {image?<img className="h-full min-h-0 w-full object-cover" loading="lazy" src={image} alt=""/>:<Gamepad2 size={36} className="text-accent"/>}</div>
 <div className="space-y-1 p-3 pr-11"><strong className="block break-words">{row.name}</strong><span className="block text-xs text-muted">{status}</span>
 {view.info&&<span className="block text-xs text-muted">{[...new Set(row.profiles.flatMap(x=>x.launcherAssociations?.map(a=>a.launcher)??[]))].join(' · ')} {row.profiles.length?' · Rig':''} {info(row)?.intel?' · Intel sources':''} {row.played?' · Played '+date(row.played):''}</span>}</div></button>
 <button className="absolute right-2 top-2 rounded-full bg-black/80 p-2 text-accent-soft" aria-label={'Favorite '+row.name} aria-pressed={favorite} onClick={toggle}><Star size={17} fill={favorite?'currentColor':'none'}/></button>{children}</article>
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
 const [query,search]=useState(''),[filter,limit]=useState('All'),[focus,open]=useState(''),[page,go]=useState(0),[group,rename]=useState(''),[only,restrict]=useState(true)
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
  choose(choices.filter(g=>g!==current));say('Registered with My Rig. Run Quick Scan to check file availability.')
 }
 const artwork=(r:Row)=>{
  let image=art[r.id]
  try{image??=localStorage.getItem(key(uid,true)+'.art.'+r.id)??''}catch{}
  return image&&image.length<=3000000&&/^data:image\/(png|jpeg|webp);base64,/i.test(image)?image:undefined
 }
 const installed=(r:Row)=>discovered.has(r.id)||r.profiles.some(p=>['present','previous'].includes(installationState(p,device,checked)))
 const status=(r:Row)=>discovered.has(r.id)&&!r.profiles.length?'Installed · launch unavailable':r.profiles.some(p=>checked[p.id])?'Installed · file present':installed(r)?'Last seen installed':r.profiles.length?'Registered · unavailable or unchecked':'No known installation'
 const recent=rows.filter(r=>r.played&&!item(r).hidden).sort((a,b)=>b.played-a.played)
 const visible=rows.filter(r=>!item(r).hidden)
 const hero=rows.find(r=>r.id===focus)??visible.find(r=>r.id===v.featured)??recent[0]??visible.find(r=>item(r).favorite)??visible.find(installed)??visible[0]
 const filtered=rows.filter(r=>!!item(r).hidden===(filter==='Hidden')&&
  (filter==='Favorites'?item(r).favorite:filter==='Installed'?installed(r):filter==='Uninstalled / unknown'?!installed(r):filter==='Profile'?selected.includes(r.id):filter.startsWith('#')?prefs.groups.find(g=>'#'+g.name===filter)?.ids.includes(r.id):true)&&
  normalize([r.name,...info(r)?.aliases??[],...item(r).tags??[]].join(' ')).includes(normalize(query)))
 filtered.sort((a,b)=>(v.sort==='Recent'?b.played-a.played:v.sort==='Added'?item(b).added-item(a).added:v.sort==='Favorites'?Number(!!item(b).favorite)-Number(!!item(a).favorite):0)||a.name.localeCompare(b.name))
 const linked=files.filter(f=>mediaGame(f,device)===hero?.id)
 const action=(m:string)=>()=>void run(m,()=>discover(m))
 function enter(id:string){open(id);route({game:id})}
 const requested=params.get('game')
 if(requested!==null){
  const row=rows.find(r=>r.id===requested&&hubUrl(r.id)!=='/library')
  if(!row)return waiting||(desktop.isAvailable&&checking)?<p role="status">Loading game…</p>:<section className={box}>Game unavailable in this library. <button className={btn} onClick={()=>route({})}>Back to Library</button></section>
  const id=row.id
  return <Suspense fallback={<p role="status">Loading Game Hub…</p>}>
   {(error||launches.error)&&<p role="alert">{error||launches.error}</p>}
   <GameHub key={id} uid={uid} row={row} rig={rig} status={status(row)} image={artwork(row)||row.profiles.find(p=>p.artworkDataUrl)?.artworkDataUrl||info(row)?.coverImage}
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
 return <main className="space-y-5 pb-12 text-ink">
 <header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-widest text-accent-soft">APX · Collection</p><h1 className="text-3xl font-semibold">Game Library</h1></div>
 <div className="flex flex-wrap gap-2">{['Collections','Customize','Add'].map(m=><button key={m} className={btn} aria-expanded={panel===m} onClick={()=>show(panel===m?'':m)}>{m==='Add'?'Manage':m}</button>)}
 </div></header>
 {desktop.isAvailable&&<div className="flex flex-wrap items-center gap-3 text-xs text-muted">
 <span role="status">{statusText(auto)}</span>
 {!!queue.length&&<button className="underline" onClick={()=>{choose(queue);show('Add')}}>{queue.length} {queue.length===1?'installation needs':'installations need'} review</button>}
 </div>}
 {desktop.isAvailable&&auto.phase==='ready'&&!rows.some(installed)&&<p className={box}>No installed games detected yet. APX will continue checking for new installations. <button className="underline" onClick={()=>show('Add')}>Troubleshoot</button></p>}
 {launches.error&&<p role="alert">{launches.error}</p>}{error&&<p role="alert">{error}</p>}<div role="status">{busy} {message} {blocked&&'Discovery paused by resource policy.'}</div>
 {busy==='Deep'&&<button className={btn} onClick={()=>void studio.cancelRigGameDeepScan()}>Cancel scan</button>}
 {panel==='Add'&&<section className={box}><h2>Manage library</h2>
 {desktop.isAvailable&&<div className="my-3 flex flex-wrap items-center gap-3">
 <label><input type="checkbox" disabled={auto.saving} checked={!!auto.prefs?.automaticQuickScan} onChange={e=>void consent(e.target.checked)}/> Automatically find installed games on this PC</label>
 <button className={btn} disabled={!!busy||blocked||auto.phase==='checking'} onClick={auto.prefs?.automaticQuickScan?()=>void refreshDiscovery(true):action('Quick')}>Scan for Games</button>
 <Link to="/my-rig">Discovery settings in My Rig</Link></div>}
 <select aria-label="Catalog game" className={field} value="" onChange={e=>{const g=catalog.find(x=>x.id===e.target.value);if(g){change(g,{hidden:false});open(g.id)}}}><option value="">Choose a game without registering an installation</option>{catalog.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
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
 <div className="flex flex-wrap gap-3">{(['density','size'] as const).map(k=><label key={k}>{k}<select className={field} value={v[k]} onChange={e=>view({[k]:e.target.value})}>{(k==='size'?['Compact','Standard','Expanded']:['Roomy','Dense']).map(x=><option key={x}>{x}</option>)}</select></label>)}
 <label><input type="checkbox" checked={v.info} onChange={e=>view({info:e.target.checked})}/> Show card details</label><button className={btn} onClick={()=>view(defaults)}>Restore defaults</button></div></section>}
 {panel==='Collections'&&<section className={box}><input className={field} placeholder="Collection name" aria-label="Collection name" value={group} maxLength={60} onChange={e=>rename(e.target.value)}/>
 <button className={btn} disabled={!label(group)||prefs.groups.some(g=>g.name===group.trim())||prefs.groups.length>=60} onClick={()=>{save({...prefs,groups:[...prefs.groups,{name:group.trim(),ids:[]}]});rename('')}}>Create collection</button>
 {prefs.groups.map((g,i)=><div className="flex flex-wrap items-center gap-2" key={g.name}><strong>{g.name}</strong>
 {hero&&<button className={btn} onClick={()=>save({...prefs,groups:prefs.groups.map(x=>x===g?{...x,ids:x.ids.includes(hero.id)?x.ids.filter(id=>id!==hero.id):[...x.ids,hero.id]}:x)})}>{g.ids.includes(hero.id)?'Remove':'Add'} {hero.name}</button>}
 <button className={btn} disabled={!label(group)||prefs.groups.some(x=>x.name===group.trim())} onClick={()=>{save({...prefs,groups:prefs.groups.map(x=>x===g?{...g,name:group.trim()}:x)});limit('All');rename('')}}>Rename to input</button>
 <button disabled={!i} className={btn} onClick={()=>{const groups=[...prefs.groups];groups.splice(i,1);groups.splice(i-1,0,g);save({...prefs,groups})}}>Move up</button>
 <button className={btn} onClick={()=>{save({...prefs,groups:prefs.groups.filter(x=>x!==g)});limit('All')}}>Delete collection</button></div>)}</section>}
 {hero&&<section className={box+' overflow-hidden border-l-4 border-l-accent'}>{(artwork(hero)||info(hero)?.coverImage)&&<img alt="" loading="lazy" className="float-right ml-4 hidden h-40 w-28 rounded-xl object-cover sm:block" src={artwork(hero)||info(hero)?.coverImage}/>}<p className="text-xs uppercase tracking-widest text-accent-soft">{hero.id===v.featured?'Featured':'Selected game'}</p><h2 className="text-2xl font-semibold">{hero.name}</h2><button className={btn} onClick={()=>enter(hero.id)}>Open Game Hub</button>
 <Play key={hero.id} row={hero} uid={uid} service={launches} details checked={checked} rediscover={action('Quick')}/>
 <p>{status(hero)} · {hero.profiles.length} Rig profiles {selected.includes(hero.id)&&' · On your profile'} {info(hero)?.publisher&&' · '+info(hero)?.publisher}</p>
 <div className="flex flex-wrap gap-2"><button className={btn} onClick={()=>view({featured:hero.id})}>Feature game</button>
 <button className={btn} onClick={()=>{change(hero,{hidden:!item(hero).hidden});open('')}}>{item(hero).hidden?'Unhide':'Hide'}</button>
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
 <nav aria-label="Library shortcuts" className="flex gap-2">{['All','Installed','Favorites'].map(f=><button key={f} className={btn} aria-pressed={filter===f} onClick={()=>{limit(f);go(0)}}>{f}</button>)}</nav>
 {!!recent.length&&<div className="flex flex-wrap items-center gap-2">Recently played {recent.slice(0,4).map(r=><button key={r.id} className={btn} onClick={()=>enter(r.id)}>{r.name}</button>)}</div>}
 <div className="flex flex-wrap gap-2"><input className={field+' max-w-xs'} placeholder="Search games and tags" aria-label="Search games" value={query} onChange={e=>{search(e.target.value);go(0)}}/>
 <select className={field+' max-w-xs'} aria-label="Filter" value={filter} onChange={e=>{limit(e.target.value);go(0)}}>{['All','Favorites','Installed','Uninstalled / unknown','Profile','Hidden',...prefs.groups.map(g=>'#'+g.name)].map(f=><option key={f}>{f}</option>)}</select>
 <select className={field+' max-w-xs'} aria-label="Sort" value={v.sort} onChange={e=>view({sort:e.target.value})}>{['Title','Recent','Added','Favorites'].map(x=><option key={x}>{x}</option>)}</select>
 <button className={btn} onClick={()=>view({layout:v.layout==='Grid'?'List':'Grid'})}>{v.layout==='Grid'?'List':'Grid'} view</button></div>
 {!filtered.length&&(!desktop.isAvailable||rows.length>0)&&<p className={box}>{rows.length?'No matching games. Try another filter.':'No games in this collection yet.'}</p>}
 <div className={'grid '+(v.layout==='Grid'?'grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] ':'')+(v.density==='Dense'?'gap-2':'gap-5')}>
 {filtered.slice(page*32,page*32+32).map(r=>{
 return <GameTile key={r.id} row={r} view={v} art={artwork(r)} status={status(r)} favorite={!!item(r).favorite} toggle={()=>change(r,{favorite:!item(r).favorite})} open={()=>enter(r.id)}><Play row={r} uid={uid} service={launches} checked={checked}/></GameTile>
 })}</div>
 {page>0&&<button className={btn} onClick={()=>go(page-1)}>Previous</button>} {filtered.length>(page+1)*32&&<button className={btn} onClick={()=>go(page+1)}>Next</button>}
 </main>
}
