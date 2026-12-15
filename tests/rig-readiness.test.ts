import test from 'node:test'
import assert from 'node:assert/strict'
import {parseProgress,checkEvidence} from '../src/rig/readiness.ts'
import {parseWindowsHardwareInventory,reconcileCapacity} from '../src/rig/hardwareInventory.ts'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {readRigArtwork} from '../electron/studio/RigArtwork.ts'
import {RigWindowsTelemetry} from '../electron/studio/RigWindowsTelemetry.ts'

test('Windows 32-bit AdapterRAM does not override fresh matching dedicated VRAM',()=>{
 const {gpus}=parseWindowsHardwareInventory(JSON.stringify({graphics:[{Name:'RTX',VendorId:'10DE',AdapterRAM:4293918720}]}))
 const sample={name:'RTX',observedAt:1000,dedicatedCapacityBytes:8151*1048576}
 assert.equal(gpus[0].dedicatedMemoryBytes,null)
 assert.equal(reconcileCapacity(gpus,[sample],1001)[0].dedicatedMemoryBytes,8151*1048576)
 for(const readings of [[],[sample,sample],[{...sample,name:'different'}],[{...sample,observedAt:2000}],[{...sample,dedicatedCapacityBytes:-1}]]){
  assert.equal(reconcileCapacity(gpus,readings,1001)[0].dedicatedMemoryBytes,null)
 }
 assert.equal(reconcileCapacity(gpus,[sample],6001)[0].dedicatedMemoryBytes,null)
 assert.equal(reconcileCapacity([...gpus,...gpus],[sample],1001)[0].dedicatedMemoryBytes,null)
})
test('shared provider drops stale, failed, future and disconnected readings without starting workers',()=>{
 const t=new RigWindowsTelemetry() as any
 Object.assign(t,{nvidiaAvailable:true,nvidiaSampledAt:1000,nvidiaAdapters:[{observedAt:1000}],windowsAvailable:true,windowsSampledAt:1000,cpuClockMHz:4200})
 assert.equal(t.snapshot(1010).nvidiaAdapters.length,1)
 for(const now of [999,6001]){
  assert.equal(t.snapshot(now).nvidiaAdapters.length,0)
  assert.equal(t.snapshot(now).cpuClockMHz,null)
 }
 t.nvidiaAvailable=false;t.windowsAvailable=false
 assert.equal(t.snapshot(1100).nvidiaAdapters.length,0)
 assert.equal(t.snapshot(1100).cpuClockMHz,null)
})
test('local walkthrough and evidence schema fail closed after corruption',()=>{
 assert.deepEqual(parseProgress(null),{seen:false,items:{}})
 const row={at:10,result:'Operator pass',digest:'d'.repeat(64),note:'Verified the recorded recovery outcome',attested:true}
 const encode=(patch:object)=>JSON.stringify({seen:true,items:{restoration:{...row,...patch}}})
 assert.equal(parseProgress(encode({}),11).items.restoration?.digest,row.digest)
 for(const patch of [{at:12},{result:'pass'},{digest:''},{note:''},{attested:false}])assert.throws(()=>parseProgress(encode(patch),11))
 assert.throws(()=>parseProgress('{'))
})
test('no checklist credit for test fixtures, missing reports or invalid performance coverage',()=>{
 assert.throws(()=>checkEvidence('restoration','synthetic event '.repeat(10)))
 assert.throws(()=>checkEvidence('gameplay',JSON.stringify({summary:{pairs:3},conditions:{blocks:3}})))
 const data={schema:'apx-competition-v1',conditions:{blocks:3},summary:{pairs:3,reasons:[]},excluded:[],runs:Array.from({length:6},()=>({hash:'b'.repeat(64),meta:{control:false},review:{gameplayOnly:true},metrics:{fps:50,coverage:20}}))}
 assert.throws(()=>checkEvidence('gameplay',JSON.stringify(data)))
 assert.throws(()=>checkEvidence('overhead',JSON.stringify(data)))
})

test('selected artwork stays bounded, checks type and releases the file',async t=>{
 const dir=await mkdtemp(join(process.cwd(),'.artwork-check-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const file=join(dir,'selected.png')
 assert.equal(await readRigArtwork('relative.png'),null)
 await writeFile(file,Buffer.alloc(2*1024*1024+1))
 assert.equal(await readRigArtwork(file),null)
 await writeFile(file,'unrelated plain text')
 assert.equal(await readRigArtwork(file),null)
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvZAAAAAElFTkSuQmCC'
 await writeFile(file,Buffer.from(png,'base64'))
 assert.equal(await readRigArtwork(file),'data:image/png;base64,'+png)
 await rm(file)
})
