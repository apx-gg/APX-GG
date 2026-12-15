import test from 'node:test'
import assert from 'node:assert/strict'
import {RigReceipts} from '../electron/studio/RigReceipts.ts'
import {setTimeout as delay} from 'node:timers/promises'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {RigCenter} from '../electron/studio/RigCenter.ts'
import {fingerprint} from '../electron/studio/CenterNative.ts'
import {approved,eligibleApp,gameVolume,insights,knobs,validateDisplay,checkPolicy} from '../src/rig/center.ts'
import {parseWindowsCounterValues} from '../src/rig/windowsTelemetry.ts'
import {registry} from '../src/rig/decision.ts'

const request={kind:'prepare',source:'ac',setting:'min',value:10,original:'a'} as const
const hw={vendor:'AMD',architecture:'x64'}
test('readable architecture and source-specific bounds required',()=>{
 const p={guid:'a',ac:{min:5,max:90,boost:1,epp:20},battery:{},digest:'d'}
 for(const vendor of ['Intel','AMD'])assert.equal(checkPolicy({...hw,vendor},p,request),5)
 for(const variant of [{...hw,architecture:'arm64'},{...hw,vendor:'Unknown'}])assert.throws(()=>checkPolicy(variant,p,request))
 for(const bad of [{value:91},{value:5},{value:0.5},{source:'battery'},{setting:'boost',value:3},{setting:'epp',value:-1}])assert.throws(()=>checkPolicy(hw,p,{...request,...bad} as any))
 for(const key of ['display-refresh','graceful-close','prepare-policy','user-startup'])assert.equal(registry.get('windows:'+key)?.automatic,false)
})
test('display requires unchanged single screen, idle state and valid rollback mode',()=>{
 const d={device:'one',width:1920,height:1080,hz:60,rates:[60,120],signature:'abc',hdr:null}
 assert.equal(validateDisplay([d],d,120,false),d)
 for(const list of [[],[d,d],[{...d,signature:'changed'}],[{...d,rates:[120]}]])assert.throws(()=>validateDisplay(list,d,120,false))
 assert.throws(()=>validateDisplay([d],d,120,true))
 assert.throws(()=>validateDisplay([d],d,90,false))
})
test('background exclusions veto approved paths and registered games stay protected',()=>{
 const path='C:/Program Files/VLC/vlc.exe',p:any={name:'vlc',category:'user',startedAt:'x',executablePath:path}
 const rule={profile:'game',path,exception:false,name:'vlc'}
 assert.equal(approved(p,[],[rule],'game'),true)
 assert.equal(approved(p,[],[rule],'other'),false)
 assert.equal(approved(p,[],[rule,{...rule,profile:'other',exception:true}],'game'),false)
 for(const category of ['security','unknown','game','apx','communication'])assert.equal(eligibleApp({...p,category},[]),false)
 assert.equal(eligibleApp(p,[{executableNames:['VLC.exe']} as any]),false)
})
test('commit, page reads and per-volume pressure retain gaps and independent sample times',()=>{
 const counters=['Memory/% Committed Bytes In Use','Memory/Page Reads/sec','LogicalDisk(C:)/% Disk Time'].map((s,i)=>({path:'\\'+s.replace('/','\\'),value:i+91}))
 const result=parseWindowsCounterValues({sampledAt:1,counters})
 assert.deepEqual([result.commitPercent,result.pageReads,result.diskByVolume?.C],[91,92,93])
 assert.equal(parseWindowsCounterValues({sampledAt:1,counters:[]}).pageReads,null)
 assert.equal(gameVolume({installationDirectory:'c:/games'} as any,[{letter:'C',free:4,size:10}])?.free,4)
 const samples=Array.from({length:20},(_,i)=>({at:1000+i*1000,cpuPercent:null,memoryTotalBytes:10,memoryUsedBytes:9,commitPercent:94,windowsAt:1000}))
 assert.equal(insights(samples,144,undefined,20000).commit,false)
 assert.equal(insights(samples.map(s=>({...s,windowsAt:s.at})),144,undefined,20000).commit,true)
 assert.equal(insights(samples,144,undefined,90000).ram,false)
})
test('manual preview rechecks idle state, records rollback separately and never creates Lab evidence',async t=>{
 const {root}=await mock(t)
 const receipts=new RigReceipts(root)
 const screen={device:'display',width:1920,height:1080,hz:60,rates:[60,120],signature:'mode',hdr:null}
 const api:any={blocked:()=>false,audit:async()=>({activePowerPlan:{value:null}}),receipts:(rows:any)=>receipts.center(rows),
   approve:async(_:string,timed:boolean)=>!timed}
 const native=async()=>({raw:[],info:{...hw,policies:[],screens:[screen],graphics:[],volumes:[]}})
 const center=new RigCenter(root,api,native,async()=>assert.fail(),async(_,hz,path)=>{
   const read=async(suffix:string)=>{
    for(let i=0;i<100;i++){
     const result=await readFile(path+suffix,'utf8').catch(()=>'')
     if(result)return result
     await delay(20)
    }
    throw Error('timeout')
   }
   assert.equal(hz,120)
   await writeFile(path+'.test','ready')
   assert.equal(await read('.arm'),'preview')
   await writeFile(path+'.ready','ready')
   assert.equal(await read(''),'undo')
   return 'Restoration verified'
 })
 await center.command({kind:'refresh',screen,hz:120})
 await receipts.flush()
 const saved=new RigReceipts(root)
 await saved.initialize()
 const records=(await saved.history()).items
 assert.equal(records.length,1)
 assert.equal(records[0]?.source,'Center')
 assert.equal(records[0]?.restoration,'Restoration verified')
 assert.equal(records[0]?.actions[0]?.requested,'120 Hz')
 assert.equal(records[0]?.frames,undefined)
})
async function mock(t:any){
 const root=await mkdtemp(join(process.cwd(),'.center-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const flags={approve:true,busy:false,deny:false,ignore:false},calls:string[]=[]
 const plans=[{guid:'a',active:true,name:'Balanced'}]
 const values:Record<string,number>={a:5}
 const api:any={audit:async()=>({activePowerPlan:{value:plans[0]},availablePowerPlans:{value:plans},powerSource:{value:'ac'}}),
 blocked:()=>flags.busy,approve:async()=>flags.approve,receipts:()=>{}}
 const native=async(ids:string[])=>{
  const raw=ids.map(guid=>({guid,raw:{['ac:'+knobs.min.guid]:values[guid]!,['ac:'+knobs.max.guid]:100}}))
  return {raw,info:{...hw,screens:[],graphics:[],volumes:[],policies:raw.map(({guid,raw})=>({guid,digest:fingerprint(raw),ac:{min:values[guid],max:100},battery:{}}))}}
 }
 const create=()=>new RigCenter(root,api,native,async(action,id,v)=>{
  calls.push(action)
  if(flags.deny)throw Error('Access denied')
  if(action==='/duplicatescheme'){plans.push({guid:v!,active:false,name:'Copy'});values[v!]=5}
  if(action==='/setacvalueindex'&&!flags.ignore)values[id!]=10
  if(action==='/changename')plans[1]!.name=v!
  if(action==='/delete')plans.pop()
 })
 return {create,flags,plans,root,calls,values}
}
test('single-index copy survives restart, ownership and fingerprint required, approved cleanup preserves original',async t=>{
 const {create,plans,calls,values}=await mock(t)
 const first=create(),trial=(await first.command(request)).state.trials[0]!
 assert.deepEqual(calls,['/duplicatescheme','/setacvalueindex','/changename'])
 const next=create();await next.initialize()
 await next.guard('a',trial.guid,trial)
 await next.guard(trial.guid,'a')
 await assert.rejects(next.guard('a',trial.guid))
 values[trial.guid]=20
 await assert.rejects(next.guard('a',trial.guid,trial))
 await assert.rejects(next.guard(trial.guid,'a'))
 await assert.rejects(next.command({kind:'remove',guid:trial.guid}))
 assert.equal(plans.length,2)
 values[trial.guid]=10
 await next.command({kind:'remove',guid:trial.guid})
 assert.equal(plans.length,1);assert.equal(values.a,5)
})
test('denial, workload, overlap and failed readback cannot authorize a trial',async t=>{
 const {create,flags,calls}=await mock(t)
 const center=create()
 flags.busy=true;await assert.rejects(center.command(request))
 flags.busy=false;flags.approve=false;await center.command(request)
 assert.equal(calls.length,0)
 flags.approve=true;flags.deny=true
 const pending=center.command(request)
 await assert.rejects(center.command(request));await assert.rejects(pending)
 flags.deny=false;flags.ignore=true
 await assert.rejects(center.command(request))
 const {state}=await center.command({kind:'inspect'})
 assert.equal(state.trials.length,0);assert.equal(state.entries.length,2)
 assert.ok(state.entries.every(v=>v.recovery))
})
test('interrupted preparation flags inspection without deleting or activating anything',async t=>{
 const {create,root,calls}=await mock(t)
 await writeFile(join(root,'rig-center.json'),JSON.stringify({entries:[{at:1,result:'Pending'}],rules:[],trials:[]}))
 const center=create();await center.initialize()
 assert.equal((await center.command({kind:'inspect'})).state.entries[0]?.recovery,true)
 assert.deepEqual(calls,[])
})

