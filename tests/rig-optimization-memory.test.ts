import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import test from 'node:test'
import type { LabConfig, LabRun } from '../src/rig/lab.ts'
import type { Target } from '../src/rig/targets.ts'
import { classifyMemoryEvidence, createOptimizationMemoryRecord, emptyOptimizationMemory, invalidateOptimizationMemoryEnvironment, invalidateOptimizationMemoryExecutables, normalizeOptimizationMemory, performanceFingerprint, sanitizeOptimizationMemoryForExport, upsertOptimizationMemory } from '../src/rig/optimizationMemory.ts'

const config=(objective:Target=60):LabConfig=>({profileId:'game-1',game:'Example Game',executables:['game.exe'],goal:'balanced',conditions:{version:'1',graphics:'High 1080p',cap:'uncapped',scenario:'repeatable route'},cpu:'Example CPU',memory:32000000000,windows:'Windows 11',drivers:'[{"name":"Example GPU","version":"1.2"}]',displays:'[{"id":"DISPLAY-SECRET","width":1920,"height":1080,"refreshRate":144}]',settings:'{}',source:'balanced',original:'plan-base',duration:60,warmup:5,target:60,objective,hardwareFingerprint:{cpuManufacturer:'Example',physicalCores:8,logicalCores:16,gpus:[{name:'Example GPU',driver:'1.2',dedicatedVramBytes:8000000000}],memoryModules:[{capacityBytes:16000000000,type:'DDR5',configuredSpeedMHz:6000}],windowsVersion:'Windows 11',windowsBuild:'1',displays:[{id:'DISPLAY-SECRET',label:'Monitor',width:1920,height:1080,refreshRate:144}]}})
function run(id:string,at:number,plan:boolean,delta:number,options:{objective?:Target;coverage?:number;restoration?:LabRun['restoration'];deviation?:number;baseDeviation?:number;watts?:number;graphics?:string}={}):LabRun{
  const c=config(options.objective??60);if(options.graphics)c.conditions={...c.conditions,graphics:options.graphics}
  const average=100+delta
  return {id,at,config:c,plan:plan?{guid:'plan-fast',name:'Performance plan',active:false}:null,pid:123,status:'accepted',restoration:options.restoration??(plan?'verified':'none'),applied:plan,samples:plan?Array.from({length:8},(_,i)=>({at:at+i*1000,cpuPercent:20,gpuPercent:80,memoryUsedBytes:1,memoryTotalBytes:2,gpuPowerWatts:options.watts??50})):Array.from({length:8},(_,i)=>({at:at+i*1000,cpuPercent:20,gpuPercent:80,memoryUsedBytes:1,memoryTotalBytes:2,gpuPowerWatts:options.watts??50})),
    measurement:{validDurationSeconds:60,expectedDurationSeconds:60,coveragePercent:options.coverage??100,invalidSamples:0,interruptions:0,sampleSufficiency:'sufficient',quality:'high',statisticalConfidence:'not-assessed'},
    frames:{count:3600,average,low1:99,low01:98,p99:10,deviation:plan?options.deviation??2:options.baseDeviation??2,stutters:0,seconds:60,validDurationSeconds:60,expectedDurationSeconds:60,coveragePercent:options.coverage??100,invalidSamples:0,interruptions:0,sampleSufficiency:'sufficient',quality:'high',target:{budget:1000/60,percent:95}},
    objectiveEvaluation:{status:plan?'meeting':'below',message:'',budgetMs:1000/60,achievementPercent:plan?95:90,fpsPerWatt:null,variabilityMs:2,criteria:[]}}
}
function matchedRuns(options:Parameters<typeof run>[4]={}){const rows:LabRun[]=[];for(let i=0;i<3;i++){const at=Date.now()-10000+i*1000;rows.push(run(`base-${i}`,at,false,0,options),run(`test-${i}`,at+100, true,5,options))}return rows}
async function loadStore(root:string){const outfile=path.join(root,'RigOptimizationMemory.mjs');await build({entryPoints:[path.resolve('electron/studio/RigOptimizationMemory.ts')],outfile,bundle:true,platform:'node',format:'esm',external:['node:*'],logLevel:'silent'});const loaded=await import(`${pathToFileURL(outfile).href}?run=${Date.now()}-${Math.random()}`);return new loaded.RigOptimizationMemory(root)}

test('memory classifies repeated target improvements and measured regressions using Lab pairs',()=>{
  const runs=matchedRuns(),anchor=runs.at(-1)!
  const result=classifyMemoryEvidence(runs,anchor.config,'plan-fast')
  assert.equal(result.pairs.length,3);assert.equal(result.classification,'beneficial');assert.equal(result.confidence,'moderate')
  const regressed=matchedRuns().map(r=>r.plan?{...r,frames:{...r.frames!,average:90,low1:90,p99:12}}:r)
  assert.equal(classifyMemoryEvidence(regressed,regressed.at(-1)!.config,'plan-fast').classification,'performance regression')
})

test('consistency, efficiency and balanced objectives use their own evidence and preserve unavailable data',()=>{
  const consistency=matchedRuns({objective:'consistency',deviation:1,baseDeviation:4})
  assert.equal(classifyMemoryEvidence(consistency,consistency.at(-1)!.config,'plan-fast').classification,'beneficial')
  const efficiency=matchedRuns({objective:'efficiency',watts:40})
  assert.equal(classifyMemoryEvidence(efficiency,efficiency.at(-1)!.config,'plan-fast').classification,'beneficial')
  const noPower=matchedRuns({objective:'efficiency'}).map(r=>({...r,samples:r.samples.map(s=>({...s,gpuPowerWatts:null}))}))
  assert.equal(classifyMemoryEvidence(noPower,noPower.at(-1)!.config,'plan-fast').classification,'insufficient evidence')
  const balanced=matchedRuns({objective:'balanced'})
  assert.equal(classifyMemoryEvidence(balanced,balanced.at(-1)!.config,'plan-fast').classification,'beneficial')
})

test('insufficient coverage and unverified restoration cannot establish benefit',()=>{
  const lowCoverage=matchedRuns({coverage:70})
  assert.equal(classifyMemoryEvidence(lowCoverage,lowCoverage.at(-1)!.config,'plan-fast').classification,'insufficient evidence')
  const badRestore=matchedRuns().map(r=>r.plan?{...r,restoration:'conflict' as const}:r)
  assert.equal(classifyMemoryEvidence(badRestore,badRestore.at(-1)!.config,'plan-fast').classification,'insufficient evidence')
})

test('fingerprint excludes executable paths and schema validation tolerates malformed records',()=>{
  const fingerprint=performanceFingerprint(config())
  assert.equal(JSON.stringify(fingerprint).includes('game.exe'),false)
  assert.equal(JSON.stringify(normalizeOptimizationMemory({schemaVersion:1,records:[{}, {id:'memory-bad',profileId:'x'}]})).includes('memory-bad'),false)
  const runs=matchedRuns(),record=createOptimizationMemoryRecord(runs,runs.at(-1)!)!
  let snapshot=emptyOptimizationMemory();snapshot=upsertOptimizationMemory(snapshot,record);snapshot=upsertOptimizationMemory(snapshot,record)
  assert.equal(snapshot.records.length,1)
})

test('sanitized export omits profile, run and display identifiers',()=>{
  const runs=matchedRuns(),record=createOptimizationMemoryRecord(runs,runs.at(-1)!)!
  const exported=sanitizeOptimizationMemoryForExport(upsertOptimizationMemory(emptyOptimizationMemory(),record))
  const text=JSON.stringify(exported)
  assert.equal(text.includes(record.profileId),false)
  assert.equal(text.includes(record.baselineRunIds[0]!),false)
  assert.equal(text.includes('DISPLAY-SECRET'),false)
  assert.match(text,/baselineRunCount/)
})

test('relevant fingerprint changes retain old evidence as requires revalidation',()=>{
  const oldRuns=matchedRuns(),oldRecord=createOptimizationMemoryRecord(oldRuns,oldRuns.at(-1)!)!
  const changed=matchedRuns().map(r=>({...r,config:{...r.config,hardwareFingerprint:{...r.config.hardwareFingerprint,gpus:[{name:'Changed GPU',driver:'2',dedicatedVramBytes:12000000000}]}}}))
  const next=createOptimizationMemoryRecord(changed,changed.at(-1)!)!
  const snapshot=upsertOptimizationMemory(upsertOptimizationMemory(emptyOptimizationMemory(),oldRecord),next)
  assert.equal(snapshot.records.length,2)
  assert.equal(snapshot.records.find(record=>record.id===oldRecord.id)?.classification,'requires revalidation')
})

test('power and Windows configuration changes invalidate evidence immediately by game profile',()=>{
  const runs=matchedRuns(),record=createOptimizationMemoryRecord(runs,runs.at(-1)!)!
  const snapshot=upsertOptimizationMemory(emptyOptimizationMemory(),record)
  const power=invalidateOptimizationMemoryEnvironment(snapshot,{powerPlanGuid:'different-plan'},123)
  assert.equal(power.records[0]?.classification,'requires revalidation')
  const setting=invalidateOptimizationMemoryEnvironment(snapshot,{windowsSettingsByProfile:{[record.profileId]:['changed']}},124)
  assert.equal(setting.records[0]?.classification,'requires revalidation')
  assert.equal(snapshot.records[0]?.classification,record.classification)
})

test('registered executable metadata changes invalidate software evidence without another benchmark',()=>{
  const runs=matchedRuns(),record=createOptimizationMemoryRecord(runs,runs.at(-1)!)!
  record.fingerprint.game={...(record.fingerprint.game as Record<string,unknown>),version:'game.exe|1.0|123|456'}
  const snapshot=upsertOptimizationMemory(emptyOptimizationMemory(),record)
  assert.equal(invalidateOptimizationMemoryExecutables(snapshot,{[record.profileId]:'123|456'}).records[0]?.classification,record.classification)
  assert.equal(invalidateOptimizationMemoryExecutables(snapshot,{[record.profileId]:'124|789'}).records[0]?.classification,'requires revalidation')
  assert.equal(invalidateOptimizationMemoryExecutables(snapshot,{[record.profileId]:null}).records[0]?.classification,'requires revalidation')
})

test('recoverable local store persists, deduplicates, deletes and clears without touching Lab evidence',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'apx-memory-'))
  try{
    const runs=matchedRuns(),anchor=runs.at(-1)!,store=await loadStore(root);await store.initialize()
    const first=await store.ingest(runs,anchor);assert.equal(first.records.length,1)
    const second=await store.ingest(runs,anchor);assert.equal(second.records.length,1)
    const saved=JSON.parse(await readFile(path.join(root,'rig-optimization-memory.json'),'utf8'))
    assert.equal(saved.records[0].classification,'beneficial')
    const reopened=await loadStore(root);assert.equal((await reopened.initialize()).records.length,1)
    await reopened.remove(saved.records[0].id);assert.equal(reopened.snapshot().records.length,0)
    await reopened.ingest(runs,anchor);await reopened.clear();assert.equal(reopened.snapshot().records.length,0)
    assert.equal(runs.length,6)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('recoverable JSON uses its backup after interrupted/corrupt primary write',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'apx-memory-recovery-'))
  try{
    const file=path.join(root,'rig-optimization-memory.json'),runs=matchedRuns(),record=createOptimizationMemoryRecord(runs,runs.at(-1)!)!
    await writeFile(file,'{"interrupted":')
    await writeFile(`${file}.bak`,JSON.stringify({schemaVersion:1,records:[record],updatedAt:10}))
    const store=await loadStore(root);const restored=await store.initialize();assert.equal(restored.records.length,1)
    assert.equal(JSON.parse(await readFile(file,'utf8')).records[0].id,record.id)
  }finally{await rm(root,{recursive:true,force:true})}
})
