import {useEffect,useState} from 'react'
import {desktopBridge} from '../platform/desktop.ts'
import type {StudioRigSnapshot} from '../studio/types.ts'
import {approved,eligibleApp,gameVolume,insights,knobs,checkPolicy,type CenterCommand,type Knob,type Source} from './center.ts'
import {resolveDisplay} from './targets.ts'
import {registry} from './decision.ts'
import type {OptimizationMemoryRecord} from './optimizationMemory.ts'

const areas=['Processor','Graphics','Memory','Display','Storage','Windows','Background applications','Game configuration']
const field='rounded-lg border border-line bg-surface px-3 py-2 text-sm disabled:opacity-50'
const card='grid gap-3 rounded-xl border border-line p-4'
const api=desktopBridge.studio
const metric=(n?:number|null,u='%')=>n==null?'Unavailable':Number(n.toFixed(1))+u
const size=(n?:number|null)=>metric(n==null?null:n/2**30,' GiB')
type Result=Awaited<ReturnType<typeof api.optimizationCenter>>
export function OptimizationCenter({snapshot,advanced,lab,memory}:{snapshot:StudioRigSnapshot;advanced:boolean;lab?:()=>void;memory?:()=>void}){
 const [area,select]=useState(areas[0]),[id,pick]=useState(''),[data,set]=useState<Result>()
 const [busy,wait]=useState(true),[error,fail]=useState(''),[records,store]=useState<OptimizationMemoryRecord[]>([])
 const [setting,choose]=useState<Knob>('min'),[source,plug]=useState<Source>('ac'),[input,edit]=useState('')
 const run=async(cmd:CenterCommand)=>{
  wait(true);fail('')
  try{set(await api.optimizationCenter(cmd))}
  catch(e){fail(String(e));if(cmd.kind!=='inspect')set(await api.optimizationCenter({kind:'inspect'}).catch(()=>undefined))}
  finally{wait(false)}
 }
 useEffect(()=>{void run({kind:'inspect'});void api.getRigOptimizationMemory().then(v=>store(v.records)).catch(()=>{})},[])
 const profiles=snapshot.settings.rigGameProfiles,game=profiles.find(g=>g.id===id)??profiles[0]
 const sys=snapshot.system,history=snapshot.resourceHistory??[],last=history.at(-1)
 const sample=last&&Date.now()-last.at<6000?last as import('./telemetry.ts').RigResourceSample:undefined
 const apps=snapshot.processMonitor?.stale?[]:snapshot.processMonitor?.processes??[]
 const games=apps.filter(p=>game?.executableNames.some(n=>n.toLowerCase().replace(/\.exe$/,'')===p.name.toLowerCase().replace(/\.exe$/,'')))
 const target=game?.target??snapshot.settings.rigPerformanceTarget
 const guard=snapshot.gameBoost?.sessions.filter(s=>s.profileId===game?.id&&s.report?.frames?.guard).sort((a,b)=>b.startedAt-a.startedAt)[0]?.report?.frames?.guard
 const hz=resolveDisplay(sys.displays,game?.displayId??snapshot.settings.rigPerformanceDisplayId).display?.refreshRate
 const budget=target==='refresh'&&hz&&hz>=24?hz:target
 const signals=insights(history,budget,guard)
 const info=data?.info,a=data?.audit,state=data?.state,p=info?.policies[0],drive=game&&gameVolume(game,info?.volumes??[])
 const change={setting,source,value:Number(input)}
 let reason=''
 try{if(info)checkPolicy(info,p,change)}catch(e){reason=String(e)}
 const pressureSeconds=drive?new Set((history as import('./telemetry.ts').RigResourceSample[]).filter(s=>s.at<=Date.now()&&Date.now()-s.at<30000&&(s.diskByVolume?.[drive.letter]??0)>=95).map(s=>Math.floor((s.windowsAt??s.at)/1000))).size:0
 const evidence=records.filter(r=>r.profileId===game?.id&&r.objective===target)
 const ready=!busy&&!snapshot.workloads.length&&!snapshot.captureBusy&&!snapshot.gameBoost?.sessions.some(s=>!s.endedAt)
 const available=info?.architecture==='x64'&&['Intel','AMD'].includes(info.vendor)&&p
 const prefs=a?.graphicsPreferences.value?.filter(v=>game?.executableNames.some(n=>v.application.toLowerCase().endsWith(n.toLowerCase())))
 return <section className="grid gap-4 text-sm">
  <header className="flex flex-wrap items-center gap-3"><h2 className="mr-auto text-lg font-semibold">Optimization Center</h2>
   <select className={field} aria-label="Game profile" value={game?.id??''} onChange={e=>pick(e.target.value)}>
   {!game&&<option value="">No registered games</option>}{profiles.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
   <button className={field} disabled={busy} onClick={()=>void run({kind:'inspect'})}>{busy?'Checking hardware…':'Refresh capabilities'}</button></header>
  <nav className="flex flex-wrap gap-2">{areas.map(v=><button key={v} aria-pressed={area===v} className={field+' aria-pressed:border-current'} onClick={()=>select(v)}>{v}</button>)}</nav>
  {state?.entries[0]&&<p role="status">Last action · {state.entries[0].action} · {state.entries[0].result}</p>}
  {error&&<p role="alert">{error}</p>}
  {!ready&&!busy&&<p>Manual changes require an idle desktop. Stop games, calls, capture and exports first.</p>}
  <article className={card}><h3 className="font-semibold">{area} · {area==='Processor'?available?'Policy trials':'Unavailable':area==='Display'?'Manual preview':area==='Background applications'?'Manual review':'Advisory'}</h3>
  {area==='Processor'&&<>
    <p>{sys.cpuModel} · {info?.vendor} {info?.architecture} · {metric(sample?.cpuPercent)} utilization</p>
    <p>{a?.activePowerPlan.value?.name??'Plan unavailable'} · {a?.powerSource.value}. Compare one change at a time. Higher minimums or aggressive boost can increase heat and power without improving frame times. Higher energy preference values favor efficiency.</p>
    {advanced&&available&&<>
    <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(knobs) as Knob[]).map(k=><div key={k} className={card}>{knobs[k].label} · AC {p.ac[k]??'—'} / battery {p.battery[k]??'—'}</div>)}</div>
    <div className="flex flex-wrap gap-2">
    <select aria-label="Power source" className={field} value={source} onChange={e=>plug(e.target.value as Source)}><option value="ac">AC</option><option value="battery">Battery</option></select>
    <select aria-label="Processor policy" className={field} value={setting} onChange={e=>{choose(e.target.value as Knob);edit('')}}>{(Object.keys(knobs) as Knob[]).map(k=><option disabled={p[source][k]==null||p[source][k]!>(k==='boost'?2:100)} key={k} value={k}>{knobs[k].label}</option>)}</select>
    {setting==='boost'?<select className={field} value={input} onChange={e=>edit(e.target.value)}><option value="">Select policy</option><option value="0">Disabled</option><option value="1">Enabled</option><option value="2">Aggressive</option></select>:
    <input aria-label="New policy value" type="number" min={0} max={100} className={field} placeholder="0–100" value={input} onChange={e=>edit(e.target.value)}/>}
    <button className={field} disabled={!ready||!!reason||!input} onClick={()=>void run({kind:'prepare',original:p.guid,...change})}>Review inactive copy</button></div>
    {input&&reason&&<p>{reason}</p>}
    {state?.trials.map(t=><div key={t.guid}>{t.name} · {t.guid} <button className={field} disabled={!ready||t.guid===p.guid} onClick={()=>void run({kind:'remove',guid:t.guid})}>Review removal</button></div>)}
    </>}
    <p>Prepare in Advanced mode before collecting a fresh Lab baseline. Use the matching power source. Windows may deny changes. Scheduling, voltage and firmware controls are unsupported.</p>
  </>}
  {area==='Graphics'&&<>
   {info?.graphics.map(g=><p key={g.name}>{g.name} · {g.kind}</p>)}
   {sys.gpuAdapters?.map(g=><p key={g.name}>{g.name} · driver {g.driver??'unavailable'}</p>)}
   <p>Shared GPU readings · {metric(sample?.gpuPercent)} · {metric(sample?.gpuPowerWatts,' W')} · {metric(sample?.gpuTemperatureC,' °C')} · VRAM {size(sample?.vramUsedBytes)} / {size(sample?.vramTotalBytes)}</p>
   <p>Windows graphics preference · {prefs?.map(v=>v.preference).join(', ')||'Unavailable'}. Review the adapter in Windows Graphics settings and restart the game. Driver profile writes are unsupported.</p>
   <p>{signals.gpu?'Possible GPU limitation. Compare a lower render scale.':'No sustained GPU limitation established.'}</p>
  </>}
  {area==='Memory'&&<>
   <p>RAM {size(sample?.memoryUsedBytes)} / {size(sample?.memoryTotalBytes)} · available {size(sample?.memoryTotalBytes&&sample.memoryUsedBytes!=null?sample.memoryTotalBytes-sample.memoryUsedBytes:null)} · commit {metric(sample?.commitPercent)} · page reads {metric(sample?.pageReads,'/s')}</p>
   <p>Game working sets · {games.map(g=>g.name+' '+size(g.workingSetBytes)).join(', ')||'Unavailable'}</p>
   {sys.hardwareDetails?.memoryModules.map((m,i)=><p key={i}>Module {i+1} · {metric(m.configuredSpeedMHz,' MHz')}</p>)}
   <p>{signals.ram||signals.commit?'Sustained pressure. Review large working sets under Background applications.':'Sustained pressure not established. Leave paging under Windows control.'}</p>
  </>}
  {area==='Display'&&<>
   {!info?.screens.length&&<p>Display modes unavailable</p>}
   {info?.screens.map(d=><div className={card} key={d.device}><p>{d.device} · {d.width} × {d.height} at {d.hz} Hz · Advanced color / HDR capability {d.hdr==null?'unavailable':d.hdr?'reported':'not reported'}</p>
    <div className="flex flex-wrap gap-2">{d.rates.map(hz=><button className={field} key={hz} disabled={!advanced||!ready||hz===d.hz||info.screens.length!==1} onClick={()=>void run({kind:'refresh',screen:d,hz})}>{hz} Hz</button>)}</div></div>)}
    <p>Choose a listed rate in Advanced on a single idle screen. Match your performance target where supported. Confirm within 15 seconds or APX attempts restoration. VRR state unavailable.</p>
  </>}
  {area==='Storage'&&<>
   <p>Installation drive · {drive?.letter??'Unavailable'} · {metric(drive&&sample?.diskByVolume?.[drive.letter])} busy</p>
   {info?.volumes.map(v=><p key={v.letter}>{v.letter} · {size(v.free)} free of {size(v.size)} · {v.media||'Type unavailable'} · {v.health||'Health unavailable'}</p>)}
   <p>{pressureSeconds>=20?'Sustained installation drive activity. ':''}{signals.disk?'Sustained system disk activity.':'Sustained disk pressure not established.'} Latest Frame Guard session · {signals.related??'Unavailable'} retained events with high disk activity. Other drives may contribute. Compare a healthy SSD with enough free space using the game launcher if repeatable stalls coincide with disk activity.</p>
  </>}
  {area==='Windows'&&<>
   <p>Game Mode · {String(a?.gameMode.value?.autoGameMode??a?.gameMode.value?.enabled??'unavailable')} · GPU scheduling {a?.gpuScheduling.value??'unavailable'} · background recording {String(a?.backgroundRecording.value?.enabled??'unavailable')}</p>
   <p>Review Gaming and Graphics in Windows Settings. Plan a reboot for scheduling changes and relaunch the game after preference changes. Review startup entries under Startup for next sign-in. Keep needed recording and security tools enabled.</p>
  </>}
  {area==='Background applications'&&<>
   <p>Review clients above 256 MiB or 2% CPU. Save work before closing. Only listed media clients support a manual close request. Exceptions block all profiles. No automatic closure.</p>
   {state?.rules.map(r=><div key={r.profile+r.path}>{profiles.find(g=>g.id===r.profile)?.name} · {r.name} · {r.exception?'Excluded':'Review allowed'} <button className={field} disabled={!ready} onClick={()=>void run({kind:'forget',profile:r.profile,path:r.path})}>Forget</button></div>)}
   {!apps.length&&<p>Waiting for process measurements</p>}
   {apps.filter(v=>eligibleApp(v,profiles)||(v.workingSetBytes??0)>=2**28||(v.cpuPercent??0)>=2).map(v=><div className="flex flex-wrap items-center gap-2" key={v.pid}><span className="mr-auto">{v.name} · {v.pid} · {size(v.workingSetBytes)} · CPU {metric(v.cpuPercent)}</span>
    {eligibleApp(v,profiles)&&game&&state?<>{[false,true].map(exception=><button className={field} disabled={!ready} key={String(exception)} onClick={()=>void run({kind:'rule',profile:game.id,pid:v.pid,exception})}>{exception?'Exclude':'Allow review'}</button>)}
    <button className={field} disabled={!ready||!approved(v,profiles,state.rules,game.id)} onClick={()=>void run({kind:'close',profile:game.id,pid:v.pid,startedAt:v.startedAt!})}>Review close</button></>:'Read-only'}</div>)}
  </>}
  {area==='Game configuration'&&<>
   <p>{game?.name??'Register a game first'} · Target {target} {budget!==target?' · '+budget+' Hz':''} · {game?.conditions?.graphics??'Graphics unknown'} · cap {game?.conditions?.cap??'unknown'}</p>
   <p>{game?.name} · {sys.gpuAdapters?.map(g=>g.name).join(', ')||'GPU unavailable'} · {size(sample?.vramTotalBytes&&sample.vramUsedBytes!=null?Math.max(0,sample.vramTotalBytes-sample.vramUsedBytes):null)} reported VRAM remaining</p>
   <p>Keep resolution and graphics fixed for controlled comparisons. Test visual changes separately in the game menu. Shared utilization may include other applications.</p>
   {!signals.gpu&&info?.screens.length===1&&<p>Use {info.screens[0].width} × {info.screens[0].height} as the reference output to preserve detail while testing.</p>}
   {signals.advice.map(v=><p key={v}>{v}</p>)}
   {evidence.some(r=>r.classification==='performance regression')&&<p>Review measured regressions before repeating these trials.</p>}
  </>}
  </article>
  <div className={card}><div className="flex flex-wrap items-center gap-2"><strong className="mr-auto">Controlled evidence · {evidence.length} records for this game and target</strong>
   <button className={field} onClick={()=>lab?.()}>Open Optimization Lab</button><button className={field} onClick={memory}>Optimization Memory</button></div>
   {advanced&&evidence.map(r=><p key={r.id}>{r.action.name} · {r.classification} · {r.confidence} confidence · restoration {r.restorationOutcome}</p>)}</div>
  {advanced&&<details className={card}><summary>Configuration history and restrictions</summary>
    {state?.entries.map(e=><p key={e.at}>{new Date(e.at).toLocaleString()} · {e.before} → {e.requested} · {e.result}</p>)}
    {[...registry.values()].map(r=><p className="my-3" key={r.id}>{r.id} · {r.automatic?'Evidence and authorization required':'Manual'} · {r.hardware} · {r.restrictions} · {r.restore} · restart {r.restart}</p>)}</details>}
 </section>
}

