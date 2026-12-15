import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {report,verify} from '../scripts/rig-competition.mjs'
import {fields,modes,frames,telemetry,order,summarize,validate} from '../src/rig/competition.ts'

const config={...Object.fromEntries(fields.map(k=>[k,'fixture'])),candidate:'boost',seconds:30,warmup:5,blocks:3,target:60}
const machine={cpu:['Test'],ram:123,video:[{DriverVersion:'A',CurrentHorizontalResolution:1920,CurrentVerticalResolution:1080,CurrentRefreshRate:240}]}
function capture(block,mode,start){
 const iso=offset=>new Date(start+offset).toISOString()
 const before={conditions:config,plan:'original',machine,utc:iso(-10000)}
 const after={plan:'original',machine,utc:iso(31000)}
 const plan=mode==='boost'?'approved':'original'
 const meta={schema:1,game:'Fixture',gamePid:42,apxPid:mode==='closed'?0:5,provider:'same',mode,block,control:false,reject:[],seconds:30,
  warmup:5,scenario:'fixture',machine,plan,finalPlan:plan,startPlan:plan,endPlan:plan,gameMode:{enabled:0},captureStart:iso(0),captureEnd:iso(30000)}
 const review={actions:mode==='boost'?'Temporary plan':'none',windowsGameMode:false,approved:true,verified:true,gameplayOnly:true,modeVerified:true,
 settingsMatched:true,noOtherEngine:true,foregroundConfirmed:true,restorationChecked:true,droppedFrames:null,continuity:{}}
 return {before,meta,after,review}
}
const rows=Array.from({length:31},(_,seconds)=>({seconds,hostCpuPct:40,gpuPctTempCPowerW:'60, 55, N/A, 4500',
 apx:{cpuPct:1,workingMiB:55},collector:{cpuPct:.2,workingMiB:20},extra:{ramMiB:8000}}))
function csv(chain='A',ms=20){
 return 'Application,ProcessID,SwapChainAddress,TimeInSeconds,MsBetweenPresents\n'+
  Array.from({length:30000/ms},(_,i)=>['Fixture.exe',42,chain,(i+1)*ms/1000,ms].join(',')).join('\n')
}
test('competition conditions, modes, provider timing, coverage, PID and chain isolation',()=>{
 assert.equal(modes.length,12)
 for(const candidate of modes.slice(1))assert.deepEqual(order(candidate,2),[candidate,'closed'])
 assert.throws(()=>validate({...config,blocks:1}))
 assert.throws(()=>validate({...config,graphics:''}))
 const a=csv(),result=frames(a,'Fixture',42,config)
 assert.equal(result.fps,50);assert.equal(result.targetPercent,0);assert.equal(result.low01,50)
 assert.equal(frames(csv('A',15),'Fixture',42,config).targetPercent,100)
 for(const invalid of [a.replace(',A,',',B,'),a.replace('42','43'),a.replace('0.02,','0.01,'),a.slice(0,a.lastIndexOf('\n',a.length-3000))])
  assert.throws(()=>frames(invalid,'Fixture',42,config))
 const cost=telemetry(rows,30)
 assert.equal(cost.watts,null);assert.equal(cost.vram,4500);assert.equal(cost.collectorMemory,20)
 assert.throws(()=>telemetry(rows.filter(s=>s.seconds<10||s.seconds>13),30))
})
test('review enforces approval, mode exclusivity, protected workloads, restoration and chronology',()=>{
 const {before,after,meta,review}=capture(1,'boost',100000)
 const check=(r=review,m=meta,post=after)=>verify(m,before,post,r,config,'boost',1)
 check()
 for(const change of [{approved:false},{verified:false},{noOtherEngine:false},{windowsGameMode:true},{gameplayOnly:false},{continuity:{notifications:'fail'}},{droppedFrames:0}])
  assert.throws(()=>check({...review,...change}))
 assert.throws(()=>check(review,{...meta,reject:['focus lost']}))
 assert.throws(()=>check(review,meta,{...after,plan:'external'}))
 assert.throws(()=>check(review,meta,{...after,utc:before.utc}))
 assert.throws(()=>check(review,{...meta,machine:{video:[]}}))
 for(const mode of ['recording','replay','voice','combined']){
  const c={...config,candidate:mode}
  const v=capture(1,mode,100000)
  const verifyRun=()=>verify(v.meta,{...v.before,conditions:c},v.after,v.review,c,mode,1)
  assert.throws(verifyRun)
  v.review.continuity={voice:'pass',replay:'pass',recording:'pass',finalization:'pass'}
  verifyRun()
 }
})
test('paired outcomes preserve negative results and reject noisy, incomplete, reordered or mixed runs',()=>{
 const runs=[1,2,3].flatMap(block=>order('boost',block).map((mode,i)=>({
  block,mode,identity:'same',hash:mode+block,start:block*10+i*3,end:block*10+i*3+1,metrics:{fps:mode==='closed'?100:90}})))
 const out=summarize(runs,config)
 assert.equal(out.status,'Measured FPS regression');assert.equal(out.metrics[0].percent,-10)
 assert.equal(summarize(runs.slice(0,2),config).status,'Insufficient evidence')
 const patch=v=>summarize(runs.map((r,i)=>i===1?{...r,...v}:r),config).status
 assert.equal(patch({metrics:{fps:145}}),'No clear FPS difference')
 for(const changed of [{start:9},{hash:'closed1'},{identity:'different'},{variant:'other plan'}])assert.equal(patch(changed),'Insufficient evidence')
})
test('offline report reads six distinct fixture files and retains interrupted attempts',async t=>{
 const dir=await mkdtemp(join(process.cwd(),'.bench-fixture-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const put=(p,v)=>writeFile(p,JSON.stringify(v))
 await put(join(dir,'conditions.json'),config)
 let start=100000
 for(let n=1;n<=3;n++)for(const mode of order(config.candidate,n)){
  const folder=join(dir,'run-'+n+'-'+mode)
  await mkdir(folder)
  const files=capture(n,mode,start)
  for(const [k,v] of Object.entries({...files,telemetry:rows}))await put(join(folder,k+'.json'),v)
  await writeFile(join(folder,'frames.csv'),csv(mode+n,mode==='closed'?20:15))
  start+=60000
 }
 const result=await report(dir)
 assert.equal(result.summary.status,'Higher measured FPS')
 assert.equal(result.runs.length,6)
 await rm(join(dir,'run-3-boost','after.json'))
 const partial=await report(dir)
 assert.equal(partial.excluded.length,1);assert.equal(partial.summary.status,'Insufficient evidence')
})

