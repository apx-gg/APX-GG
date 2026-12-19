import {useEffect,useSyncExternalStore} from 'react'
import {desktopBridge as desktop} from '../platform/desktop.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
import {useResourcePolicy} from '../resourcePolicy.ts'
import type {RigGameDiscoverySettings as Settings} from '../rig/gameDiscoverySettings.ts'
import type {InstalledRigGame as Game} from '../rig/installedGames.ts'
import {classify,titleId} from './discovery.ts'
import {secondaryButton} from '../styles/ui.ts'

type State={prefs?:Settings;phase:'initial'|'off'|'checking'|'ready'|'paused'|'error';games:Game[];review:Game[];registered:Record<string,boolean>;saving?:boolean}
let state:State={phase:'initial',games:[],review:[],registered:{}}
const listeners=new Set<()=>void>()
function publish(patch:Partial<State>){state={...state,...patch};listeners.forEach(f=>f())}
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export const useDiscovery=()=>useSyncExternalStore(subscribe,()=>state)
const studio=desktop.studio
let generation=0,active=false,running=false,blocked=true,last=0
const paused=()=>blocked||document.hidden||getWorkspaceActivity().length>0
const providers=['steam','epic','riot','ubisoft']
export async function refreshDiscovery(force=false){
 if(!active||running||!state.prefs?.automaticQuickScan)return
 if(paused()){publish({phase:'paused'});return}
 if(!force&&Date.now()-last<60000)return
 running=true
 const current=generation
 const pending=new Map(state.games.concat(state.review).map(g=>[g.installationId,g]))
 try{
  publish({phase:'checking'})
  const enabled=state.prefs.enabledLaunchers.filter(p=>providers.includes(p))
  if(!enabled.length)throw Error()
  for(const provider of enabled){
   if(paused()||current!==generation)throw Error()
   const unsubscribe=studio.onDiscoveryBatch(batch=>{
    if(current!==generation||paused())return
    const visible=new Map(state.games.map(g=>[g.installationId,g]))
    for(const g of batch)if(g.launcher===provider)visible.set(g.installationId,g)
    publish({games:[...visible.values()]})
   })
   const result=await studio.getRigInstalledGames(provider).finally(unsubscribe)
   if(current!==generation||paused())throw Error()
   for(const [key,g] of pending)if(g.launcher===provider)pending.delete(key)
   for(const game of result.games)pending.set(game.installationId,game)
   const games:Game[]=[],review:Game[]=[]
   for(const g of pending.values()){
    const kind=classify(g)
    if(kind==='review')review.push(g)
    else if(kind!=='ignore')games.push(g)
   }
   publish({games,review,registered:result.registered??{}})
  }
  last=Date.now()
  publish({phase:'ready'})
 }catch{if(current===generation)publish({phase:paused()?'paused':'error'})}
 finally{running=false;if(current!==generation&&active)void refreshDiscovery(true)}
}
export function syncDiscoverySettings(prefs:Settings){
 generation++
 last=0
 publish({prefs,games:[],review:[],registered:{},phase:prefs.automaticQuickScan?'checking':'off'})
 void refreshDiscovery(true)
}
export async function consent(allow:boolean){
 if(state.saving)return
 publish({saving:true})
 try{
  const prefs=await studio.discoverySettings()
  const settings=await studio.updateSettings({rigGameDiscovery:{...prefs,automaticQuickScan:allow,...(!allow?{startupRefresh:false}:{})}})
  syncDiscoverySettings(settings.rigGameDiscovery)
  try{localStorage.setItem('apx.discovery.answered','1')}catch{/* device settings still apply */}
 }catch{publish({phase:'error'})}finally{publish({saving:false})}
}
export function DiscoveryLifecycle(){
 const policy=useResourcePolicy()
 const hold=policy.game||!policy.optional||policy.profile==='Gaming Priority'||policy.profile==='Low Resource'
 useEffect(()=>{blocked=hold;if(!hold)void refreshDiscovery(state.phase==='paused')},[hold])
 useEffect(()=>{
  if(!desktop.isAvailable)return
  active=true
  const token=++generation
  void studio.discoverySettings().then(p=>{if(token===generation)syncDiscoverySettings(p)}).catch(()=>{if(token===generation)publish({phase:'error'})})
  const resume=()=>{if(!paused())void refreshDiscovery(state.phase==='paused')}
  const off=subscribeWorkspaceActivity(resume)
  const offHint=studio.onDiscoveryHint(()=>{
   if(!state.prefs?.automaticQuickScan)return
   if(paused())publish({phase:'paused'})
   else void refreshDiscovery()
  })
  window.addEventListener('focus',resume)
  document.addEventListener('visibilitychange',resume)
  const timer=window.setInterval(()=>{if(state.prefs?.automaticQuickScan)resume()},300000)
  return ()=>{active=false;generation++;off();offHint();clearInterval(timer);window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',resume)}
 },[])
 return null
}
export function DiscoveryPrompt(){
 const s=useDiscovery()
 if(!desktop.isAvailable||s.prefs?.automaticQuickScan)return null
 try{if(localStorage.getItem('apx.discovery.answered'))return null}catch{/* storage disabled */}
 return <section className="mt-5 rounded-xl border border-line p-4">
  <h2 className="font-semibold">Find my games on this PC</h2>
  <p className="my-2 text-sm text-muted">Allow APX to check enabled launcher libraries now and for future installations. Discovery stays local and never launches games or approves boosts. Change this in Library → Manage.</p>
  <button className={secondaryButton} disabled={s.saving} onClick={()=>void consent(true)}>Allow automatic discovery</button>
  <button className="ml-4 text-sm" disabled={s.saving} onClick={()=>void consent(false)}>No thanks</button>
  {s.phase==='error'&&<p role="alert">Could not save discovery settings. Retry in Library → Manage.</p>}
 </section>
}
export function statusText(s:State){
 if(s.phase==='error')return 'Discovery unavailable. Check enabled providers in My Rig or retry in Manage.'
 if(s.phase==='off')return 'Automatic discovery is off. Enable it in Manage.'
 if(s.phase==='paused')return 'Discovery paused until APX is idle.'
 if(s.phase==='initial')return 'Checking discovery settings…'
 if(s.phase==='checking')return s.games.length?'Checking for new installations…':'Discovering your games…'
 const count=new Set(s.games.map(titleId)).size
 return count?count+' game'+(count===1?'':'s')+' discovered':'Library up to date'
}
