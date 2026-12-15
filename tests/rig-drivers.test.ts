import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {RigDrivers} from '../electron/studio/RigDrivers.ts'
import {observations,parseDriver,compareVersions,release,matching,changes,eligibleMemory,comparisons,freshCache,links,type Snapshot} from '../src/rig/drivers.ts'
import type {LabRun} from '../src/rig/lab.ts'
const input={DeviceClass:'display',DeviceName:'NVIDIA GeForce RTX 5060',HardwareID:'PCI\\VEN_10DE&DEV_2D05&REV_A1',
 DriverProviderName:'NVIDIA',DriverVersion:'32.0.16.2147',IsSigned:true,DriverDate:'2026-12-01'}
const d=parseDriver(input,'key')!
const os='Windows 11 Pro 26200 x64'
const a:Snapshot={devices:[d],at:1,hardware:'machine',software:'one',os}
const b:Snapshot={...a,at:500000,software:'two',devices:[{...d,version:'32.0.16.2200'}]}
test('inventory preserves missing dates and unknown signatures and restricts class',()=>{
 assert.equal(d.installed,'');assert.equal(d.signed,true)
 assert.equal(parseDriver({DeviceClass:'NET'},'net')?.signed,null)
 assert.equal(parseDriver({DeviceClass:'unknown'},'id'),undefined)
 assert.equal(parseDriver(input,''),undefined)
 assert.equal(changes(a,b)[0].from?.version,d.version)
 assert.equal(changes(a,a).length,0)
 assert.equal(changes(a,{...b,devices:[]})[0].to,undefined)
})
test('context timeline excludes boundary-crossing observations and caps history',()=>{
 const rows=Array.from({length:16},(_,i)=>({source:'Receipt' as const,at:i,end:i+1,detail:'test'}))
 const included=observations(rows,1,16)
 assert.equal(included.length,12)
 assert.equal(included[0].at,14)
 assert.equal(observations(rows,5,6).length,0)
})
test('numeric versions, release hardware and platform matching',()=>{
 assert.equal(compareVersions('1.10.0','1.9.21'),1)
 assert.equal(compareVersions('1.0.0','1.0'),0)
 assert.equal(compareVersions('beta','1.0'),null)
 assert.equal(release(d,os),'Matches 621.47')
 for(const other of [{...d,name:d.name+' Laptop GPU'},{...d,hardware:'PCI\\VEN_10DE&DEV_2D06'}])assert.equal(release(other,os),undefined)
 assert.equal(release(d,'Windows 10 x64'),undefined)
 const offer={channel:'Optional' as const,title:'Fixture',hardware:d.hardware,version:'32.0.16.2200'}
 assert.deepEqual(matching(d,[offer,{...offer,hardware:'similar'},{...offer,version:d.version}]),[offer])
})
test('driver cutoff invalidates mixed and missing runs without mutating history',()=>{
 const record={classification:'beneficial',baselineRunIds:['a'],optimizedRunIds:['b'],eligibilityReasons:[],comparisonEligible:true}
 const snapshot={records:[record]} as any
 const runs=[{id:'a',at:100},{id:'b',at:200}] as LabRun[]
 assert.equal(eligibleMemory(snapshot,runs,120).records[0].comparisonEligible,false)
 assert.equal(eligibleMemory(snapshot,runs.slice(1),90).records[0].classification,'requires revalidation')
 assert.equal(eligibleMemory(snapshot,runs,90).records[0].comparisonEligible,true)
 assert.equal(record.classification,'beneficial')
})
function run(at:number,s:Snapshot,average:number):LabRun{
 const {name,version}=s.devices[0]
 return {id:String(at),at,endedAt:at+31000,status:'accepted',plan:null,restoration:'none',samples:[],
  config:{game:'Control',profileId:'p',duration:30,conditions:{graphics:'same',version:'1',scenario:'same',cap:'none'},
   cpu:'fixture',memory:1,windows:'11',displays:'same',settings:'same',drivers:JSON.stringify([{name,driverVersion:version}]),
   hardwareFingerprint:{gpus:[{name,driver:version}]}},
  measurement:{quality:'high',coveragePercent:99,validDurationSeconds:30,interruptions:0},frames:{count:3000,average,p99:14,deviation:1,stutters:2}} as LabRun
}
test('driver observations require independent repeated reviewed baselines with high coverage',()=>{
 const before=[1,2,3].map(i=>run(i*50000,a,100))
 const after=[1,2,3].map(i=>run(i*50000+b.at,b,90))
 const compare=(runs:LabRun[])=>comparisons(a,b,runs,900000)[0]
 assert.equal(compare([...before,...after]).status,'Observed FPS regression')
 assert.equal(compare([...before,after[0],after[0]]).status,'Insufficient evidence')
 assert.equal(compare([...before,...after]).metrics.at(-1)?.after,null)
 after[0].frames!.average=123
 assert.equal(compare([...before,...after]).status,'No clear FPS difference')
 after[0].measurement!.coveragePercent=80
 assert.equal(compare([...before,...after]).status,'Insufficient evidence')
 after.forEach(r=>r.config.conditions.cap='60')
 assert.equal(compare([...before,...after]),undefined)
 assert.deepEqual(comparisons(a,{...b,hardware:'different'},before,900000),[])
})
test('bounded local cache, idle gates, failed source, restart and privacy cleanup',async t=>{
 const root=await mkdtemp(join(process.cwd(),'.drivers-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 let idle=false,scans=0,lookups=0,changes=0,url=''
 const api={idle:()=>idle,changed:()=>{changes++},open:async(v:string)=>{url=v},runs:()=>[],
  context:async()=>({guard:0,stability:0,memory:0,receipts:0,profiles:[]}),
  scan:async()=>({...(!scans++?a:b),at:Date.now()}),
  lookup:async()=>{if(++lookups===1)throw Error('offline');return []}}
 const svc=new RigDrivers(root,api)
 await svc.initialize()
 await svc.command({kind:'view'});assert.equal(scans,0)
 idle=true
 await svc.command({kind:'view'});await svc.command({kind:'view'});assert.equal(scans,1)
 assert.match((await svc.command({kind:'offers'})).message,/unavailable/)
 await svc.command({kind:'offers'});await svc.command({kind:'offers'});assert.equal(lookups,2)
 assert.equal(freshCache({hours:6,history:[a],cutoff:0,keep:5,cache:{at:1,key:a.software,offers:[]}},21600001),false)
 const changed=await svc.command({kind:'refresh'})
 assert.equal(changed.cachedAt,undefined);assert.equal(changes,1)
 await assert.rejects(svc.command({kind:'open',vendor:'file:///bad'} as any))
 await svc.command({kind:'open',vendor:'AMD'});assert.equal(url,links.AMD)
 const reopened=new RigDrivers(root,api);await reopened.initialize()
 assert.equal(reopened.cutoff,changed.cutoff)
 assert.equal((await reopened.command({kind:'view'})).history.length,2)
 await reopened.command({kind:'clear'})
 for(const suffix of ['','.bak'])assert.equal(JSON.parse(await readFile(join(root,'rig-drivers-v1.json'+suffix),'utf8')).history.length,0)
})

