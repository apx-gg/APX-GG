import test from 'node:test'
import assert from 'node:assert/strict'
import { effectiveTarget, evaluateObjective, PerformanceStatusTracker, resolveDisplay, resolveTarget, TargetTracker, validTarget } from '../src/rig/targets.ts'
import { normalizeRigDashboardPreferences, validateRigDashboardPreferencePatch } from '../src/rig/dashboard.ts'
import { normalizeRigGameProfiles } from '../src/rig/gameProfiles.ts'
import { FrameSeries } from '../src/rig/boostMetrics.ts'
import { checkRequest, mismatches, type LabConfig } from '../src/rig/lab.ts'

test('global target normalization persists valid objectives and preserves legacy defaults', () => {
  const legacy = normalizeRigDashboardPreferences({ rigPerformanceGoal:'competitive' })
  assert.equal(legacy.rigPerformanceTarget, 'uncapped')
  assert.equal(legacy.rigPerformanceDisplayId, null)
  const next = validateRigDashboardPreferencePatch({ rigPerformanceTarget:165,rigPerformanceDisplayId:'monitor-2' })
  assert.equal(next.rigPerformanceTarget,165)
  assert.equal(normalizeRigDashboardPreferences({...legacy,...next}).rigPerformanceTarget,165)
  assert.throws(()=>validateRigDashboardPreferencePatch({rigPerformanceTarget:'invalid'}))
})

test('existing profile targets remain overrides and missing legacy targets inherit global', () => {
  const base={id:'my-game',name:'My Game',executableNames:['mygame.exe'],preset:'balanced',performanceGoal:'balanced',autoBoostApproved:false}
  const profiles=normalizeRigGameProfiles([base,{...base,id:'custom-game',target:144}])
  assert.equal(profiles[0]?.target,undefined)
  assert.equal(effectiveTarget(profiles[0]?.target,120),120)
  assert.equal(effectiveTarget(profiles[1]?.target,120),144)
  assert.equal(validTarget(144),true)
  assert.equal(validTarget(1001),false)
})

test('refresh matching uses an explicit monitor on multi-display systems and single-display fallback only', () => {
  const displays=[{id:'a',label:'Primary',refreshRate:60,primary:true},{id:'b',label:'Gaming',refreshRate:165,primary:false}]
  assert.equal(resolveDisplay(displays).source,'selection-required')
  const selected=resolveDisplay(displays,'b')
  assert.equal(selected.display?.refreshRate,165)
  assert.equal(resolveTarget('refresh',selected.display?.refreshRate),165)
  assert.equal(resolveDisplay(displays,'missing').source,'unavailable')
  assert.equal(resolveDisplay([displays[1]!]).source,'single-display')
})

test('frame measurement reports valid time, coverage, invalid rows and sample quality', () => {
  const series=new FrameSeries(6000,undefined,100,undefined,2)
  series.ingest('ProcessID,SwapChainAddress,MsBetweenPresents',77)
  for(let i=0;i<200;i++)series.ingest(`77,chain,10`,77)
  for(let i=0;i<12;i++)series.ingest('77,chain,NA',77)
  const f=series.summary()!
  assert.equal(f.validDurationSeconds,2)
  assert.equal(f.expectedDurationSeconds,2)
  assert.equal(f.coveragePercent,100)
  assert.equal(f.invalidSamples,12)
  assert.equal(f.quality,'degraded')
  assert.equal(f.statisticalConfidence,'not-assessed')
  assert.equal(f.target?.percent,100)
})

test('target scoring excludes missing intervals and uses distinct criteria for consistency, efficiency and balanced quality', () => {
  const tracker=new TargetTracker(100)
  tracker.add(10);tracker.add(20)
  assert.ok(Math.abs(tracker.summary().percent-33.333)<.01)
  const frames={count:1200,current:120,average:120,low1:100,low01:90,p50:8,p99:12,deviation:.5,stutters:0,coveragePercent:100,quality:'high',target:{budget:8.333,percent:92},rolling:{target:{budget:8.333,percent:92,validSeconds:10},p50:8,p99:12,deviation:.5,low1:100,stuttersPerMinute:0,count:1200,seconds:10}}
  assert.equal(evaluateObjective({target:120,frames}).status,'meeting')
  assert.equal(evaluateObjective({target:'consistency',frames}).status,'meeting')
  assert.equal(evaluateObjective({target:'efficiency',frames,gpuPowerWatts:[null,null]}).status,'insufficient')
  assert.match(evaluateObjective({target:'efficiency',frames,gpuPowerWatts:[40,40,40,40,40]}).message,/baseline is required/)
  assert.equal(evaluateObjective({target:'balanced',frames,currentGraphics:'high'}).status,'insufficient')
  assert.equal(evaluateObjective({target:'balanced',frames,currentGraphics:'high',baselineGraphics:'high',baselineAverageFps:120,baselineP99Ms:12,performanceGoal:'visual-quality'}).status,'meeting')
  assert.equal(evaluateObjective({target:'balanced',frames,currentGraphics:'ultra',baselineGraphics:'high',baselineAverageFps:120,baselineP99Ms:12,performanceGoal:'visual-quality'}).status,'insufficient')
  assert.equal(evaluateObjective({target:120,frames,monitoringAvailable:false}).status,'unavailable')
})

test('live performance status transitions use five-second hysteresis', () => {
  const tracker=new PerformanceStatusTracker()
  assert.equal(tracker.update('below',1000),'collecting')
  assert.equal(tracker.update('below',5999),'collecting')
  assert.equal(tracker.update('below',6000),'below')
  assert.equal(tracker.update('meeting',7000),'below')
  assert.equal(tracker.update('meeting',12000),'meeting')
})

test('benchmark objectives are temporary request data and objective differences break comparability',()=>{
  const profile={id:'my-game',name:'My Game',executableNames:['mygame'],preset:'balanced' as const,performanceGoal:'balanced' as const,
    autoBoostApproved:false,collectFrames:true,conditions:{version:'1',graphics:'high',cap:'uncapped',scenario:'route'}}
  const request={profileId:profile.id,duration:60,warmup:10,plan:null,target:144,displayId:'display-2'}
  checkRequest(request,profile)
  assert.equal(profile.target,undefined)
  assert.throws(()=>checkRequest({...request,target:0},profile))
  const base={profileId:profile.id,duration:60,warmup:10,conditions:profile.conditions} as LabConfig
  assert.deepEqual(mismatches({...base,objective:144,target:144,targetDisplayId:'display-2'}, {...base,objective:165,target:165,targetDisplayId:'display-2'}),['objective','target'])
})

test('capture interruptions are counted separately from valid stutter intervals',()=>{
  const series=new FrameSeries(1000,{warmup:0,duration:10},60)
  series.ingest('ProcessID,SwapChainAddress,TimeInSeconds,MsBetweenPresents',1)
  series.ingest('1,a,0.016,16',1)
  series.ingest('1,a,0.032,16',1)
  series.ingest('1,a,0.100,16',1)
  const f=series.summary()!
  assert.equal(f.interruptions,1)
  assert.equal(f.invalidSamples,1)
  assert.equal(f.count,2)
})
