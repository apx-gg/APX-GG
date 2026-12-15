import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { release } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import {canTest} from '../../src/rig/planPolicy.js'
import {gameBuild,planPolicies} from './RigPolicy.js'
import {effectiveTarget, evaluateObjective, resolveDisplay, resolveTarget, type Target} from '../../src/rig/targets.js'
import { FrameSeries, pressure } from '../../src/rig/boostMetrics.js'
import {compareLab} from '../../src/rig/labComparison.js'
import { checkRequest, mismatches, type LabRun, type LabCommand, type LabConfig, type LabSample, type LabProgress } from '../../src/rig/lab.js'
import type { RigGameProfile } from '../../src/rig/gameProfiles.js'
import type { RigGameBoostService } from './RigGameBoostService.js'
import type { RigOptimizationService } from './RigOptimizationService.js'
import type { StudioManager } from './StudioManager.js'
import { captureFrames } from './RigFrames.js'
import { readRecoverableJson, writeRecoverableJson } from './studioConfigFile.js'
import { RigOptimizationMemory } from './RigOptimizationMemory.js'

export async function labContext(studio:StudioManager,p:RigGameProfile,duration:number,warmup:number,pid:number,selection?:{target?:Target;displayId?:string|null}) {
  const audit=await studio.scanSystemConfiguration()
  const {system,settings}=await studio.getRigSnapshot()
  const active=audit.activePowerPlan.value
  const drivers=audit.gpuDrivers.value
  const source=audit.powerSource.value
  if (!active || !p.conditions || !system.cpuModel || !system.memoryTotalBytes || !drivers?.length || !source || source==='unknown')
    throw Error('Incomplete hardware, game or Windows snapshot.')
  const plans=audit.availablePowerPlans.value??[]
  const policies=await planPolicies(plans,source)
  if(!policies.some(v=>v.guid===active.guid)) throw Error('Cannot read active Windows policy.')
  const objective=selection?.target??effectiveTarget(p.target,settings.rigPerformanceTarget)
  const selectedDisplay=selection?.displayId!==undefined?selection.displayId:p.displayId??settings.rigPerformanceDisplayId
  const display=resolveDisplay(system.displays,selectedDisplay)
  const resolvedFps=resolveTarget(objective,display.display?.refreshRate)
  const targetCriteria=objective==='consistency'?['1% low >= 75% of average FPS','Frame-time deviation <= 10% of median','P99 frame time <= 1.5x median','No more than 2 >50 ms stutters per minute']:objective==='efficiency'?['FPS per measured average GPU watt','At least five positive watt samples','Comparable baseline required']:objective==='balanced'?[`Selected ${p.performanceGoal} preference sets the required FPS floor`,'Keep the recorded graphics conditions unchanged','P99 frame time must remain within 5% of baseline','Visual quality is not inferred from FPS']:typeof objective==='number'||objective==='refresh'?['At least 90% of valid present time within the resolved frame-time budget']:['Observe maximum presented throughput; APX applies no FPS cap']
  const hw=system.hardwareDetails
  const config:LabConfig={ build:await gameBuild(pid),policies,profileId:p.id,game:p.name,executables:p.executableNames,goal:p.performanceGoal,conditions:p.conditions,
    cpu:system.cpuModel,memory:system.memoryTotalBytes,windows:release(),drivers:JSON.stringify(drivers),
    displays:JSON.stringify(audit.activeDisplays.value),settings:JSON.stringify([audit.gameMode.value,audit.gpuScheduling.value,
      audit.backgroundRecording.value,audit.graphicsPreferences.value?.filter(v=>p.executableNames.some(n=>v.application.toLowerCase().endsWith(n+'.exe'))).map(v=>v.preference)]),
    target:resolvedFps??objective,objective,targetDisplayId:display.display?.id??null,targetRefreshRate:display.display?.refreshRate??null,targetCriteria,
    hardwareFingerprint:{cpuManufacturer:hw?.cpu.manufacturer??null,physicalCores:hw?.cpu.physicalCores??null,logicalCores:hw?.cpu.logicalCores??null,
      gpus:hw?.gpus.map(g=>({name:g.name,driver:g.driver,dedicatedVramBytes:g.dedicatedMemoryBytes}))??[],
      memoryModules:hw?.memoryModules.map(m=>({capacityBytes:m.capacityBytes,type:m.type,configuredSpeedMHz:m.configuredSpeedMHz}))??[],
      windowsVersion:hw?.os.caption??null,windowsBuild:hw?.os.build??null,
      displays:system.displays.map(d=>({id:d.id,label:d.label,width:d.width,height:d.height,refreshRate:d.refreshRate}))},
    original:active.guid,source,duration,warmup }
  return {config,plans:plans.filter(p=>policies.some(v=>v.guid===p.guid))}
}

export class RigLab {
  private file:string
  private runs:LabRun[]=[]
  private task?:Promise<void>
  private cancelled=false
  private phase='Ready'
  private remaining=0
  private progress?:LabProgress
  private context:typeof labContext
  private studio:StudioManager
  private boost:RigGameBoostService
  private service:RigOptimizationService
  private memory:RigOptimizationMemory
  private memoryReady=false
  private unsubscribeHardware?:()=>void
  constructor(root:string,studio:StudioManager,boost:RigGameBoostService,service:RigOptimizationService,context=labContext) {
    this.context=context
    this.file=join(root,'rig-lab.json')
    this.memory=new RigOptimizationMemory(root)
    this.studio=studio; this.boost=boost; this.service=service
    this.unsubscribeHardware=this.studio.onHardwareInventoryRefresh?.(system=>{if(this.memoryReady&&this.memory.snapshot().records.length)void this.revalidateMemory(system).catch(()=>undefined)})
  }
  evidenceRuns(){return this.snapshot().runs}
  optimizationMemorySnapshot(){return this.memory.snapshot()}
  async removeOptimizationMemoryRecord(id:string){return this.memory.remove(id)}
  async clearOptimizationMemory(){return this.memory.clear()}
  get busy(){return !!this.task || this.runs.some(r=>r.restoration==='pending'||r.restoration==='conflict')}
  dispose(){this.memoryReady=false;this.unsubscribeHardware?.();this.unsubscribeHardware=undefined}
  snapshot(){return {progress:this.progress,runs:this.runs.map(({samples,...r})=>({...r,samples:sampleMeans(samples)})),phase:this.phase,remaining:this.remaining,busy:this.busy}}
  receipts?:(runs:LabRun[])=>void
  private async persist(){
    await writeRecoverableJson(this.file,{schema:2,runs:this.runs})
    this.receipts?.(this.runs)
  }
  private async revalidateMemory(system:Awaited<ReturnType<StudioManager['getRigSnapshot']>>['system']){
    await this.memory.invalidateHardwareChanges(system)
    const audit=await this.studio.scanSystemConfiguration?.().catch(()=>null)
    if(!audit)return
    const profiles=await this.studio.getRigGameProfiles?.().catch(()=>[])??[]
    const preferences=audit.graphicsPreferences.value
    const windowsSettingsByProfile=Object.fromEntries(profiles.map(profile=>[profile.id,[audit.gameMode.value,audit.gpuScheduling.value,audit.backgroundRecording.value,
      preferences?.filter(item=>profile.executableNames.some(name=>item.application.toLowerCase().endsWith(`${name}.exe`))).map(item=>item.preference)]]))
    await this.memory.invalidateEnvironmentChanges({powerPlanGuid:audit.activePowerPlan.value?.guid??null,powerSource:audit.powerSource.value??null,windowsSettingsByProfile})
    const executableChanges:Record<string,string|null>={}
    await Promise.all(profiles.filter(profile=>profile.primaryExecutablePath).map(async profile=>{try{const info=await stat(profile.primaryExecutablePath!);if(!info.isFile())throw Error('not a file');const ticks=BigInt(Math.round(info.mtimeMs*10_000))+621355968000000000n;executableChanges[profile.id]=`${info.size}|${ticks}`}catch{executableChanges[profile.id]=null}}))
    await this.memory.invalidateExecutableChanges(executableChanges)
  }
  async initialize(){
    await this.memory.initialize()
    const raw=await readRecoverableJson(this.file) as {runs?:LabRun[]}|null
    if (Array.isArray(raw?.runs)) this.runs=raw.runs
    for(const run of this.runs) {
      if(run.status==='running') run.status='interrupted'
      if(run.restoration==='pending') await this.restore(run)
    }
    if(this.runs.length) await this.persist()
    if(!this.runs.length&&!this.memory.snapshot().records.length){
      this.memoryReady=true
      return
    }
    const rigSnapshot=await this.studio.getRigSnapshot?.().catch(()=>null)
    if(rigSnapshot)await this.revalidateMemory(rigSnapshot.system)
    this.memoryReady=true
    if(rigSnapshot?.settings.rigAutoEvidenceCollection){
      for(const run of this.runs) if(run.status==='accepted'&&run.plan){
        try{await this.memory.ingest(this.runs,run)}catch(error){run.detail='Lab result saved, but Optimization Memory could not persist it: '+(error instanceof Error?error.message:'storage error')}
      }
    }
  }
  private async restore(run:LabRun) {
    if(!run.transaction) return
    try {
      const t=(await this.service.listHistory()).find(v=>v.id===run.transaction)
      if(!t && !run.applied){
        const live=(await this.studio.scanSystemConfiguration()).activePowerPlan
        if(live.status==='available' && live.value?.guid===run.config.original){run.restoration='none';return}
      }
      if (!t || t.actionId!=='windows:power-plan' || t.original!==run.config.original || t.proposed!==run.plan?.guid) throw Error('No matching transaction')
      run.applicationResult=t.status
      if (!['rolled-back','unchanged'].includes(t.status)) {
        const result=await this.service.restorePowerPlan(t.id,Date.now())
        if(result.status!=='verified') throw Error('Restore failed')
      }
      run.restoredAt=Date.now()
      run.restoration='verified'
    } catch(error){run.externalConflict=error instanceof Error&&error.message.includes('Windows power settings changed')
      run.restoration='conflict'; run.detail='Review Windows power settings and transaction history. Automatic changes paused.'}
  }
  async cancel(){this.cancelled=true; await this.task}
  async command(cmd:LabCommand,approve:(message:string)=>Promise<boolean>){
    if(cmd==='cancel') return this.cancel()
    if(this.task) throw Error('A benchmark is already running.')
    this.cancelled=false
    this.task=this.perform(cmd,approve).catch(error=>{this.phase='Unable to complete request';throw error}).finally(()=>{this.studio.monitor?.('Lab',false);this.task=undefined;this.remaining=0;this.progress=undefined})
    return this.task
  }
  private async perform(cmd:Exclude<LabCommand,'cancel'>,approve:(message:string)=>Promise<boolean>){
    if(cmd==='retry'){
      for(const r of this.runs) if(r.restoration==='conflict') await this.restore(r)
      await this.persist(); return
    }
    if('review' in cmd){
      const r=this.runs.find(r=>r.id===cmd.review)
      if(!r || r.status!=='review' || typeof cmd.accept!=='boolean') throw Error('No pending review')
      r.status=cmd.accept?'accepted':'rejected'
      if(cmd.accept){
        r.comparison=compareLab(this.snapshot().runs,r)
        try{if((await this.studio.getRigSnapshot()).settings.rigAutoEvidenceCollection)await this.memory.ingest(this.runs,r)}
        catch(error){r.detail='Lab result was saved, but Optimization Memory could not persist it: '+(error instanceof Error?error.message:'storage error')}
      }
      this.phase=cmd.accept?'Run saved':'Run excluded'
      await this.persist();return
    }
    if(this.boost.busy || this.runs.some(r=>r.restoration==='conflict')) throw Error('Resolve the existing optimization first.')
    const p=(await this.studio.getRigGameProfiles()).find(v=>v.id===cmd.profileId)
    if(!p) throw Error('Select a game.')
    checkRequest(cmd,p)
    const pid=this.identity(p)
    this.phase='Checking game and hardware'
    this.progress={profileId:p.id,game:p.name,duration:cmd.duration,warmup:cmd.warmup,seconds:0,frames:0,samples:0}
    const {config,plans}=await this.context(this.studio,p,cmd.duration,cmd.warmup,pid,{target:cmd.target,displayId:cmd.displayId})
    const plan=plans.find(v=>v.guid===cmd.plan)??null
    if(cmd.plan && (!plan || plan.guid===config.original || !canTest(config.source,plan.name,plan.trial))) throw Error('That plan is unavailable for this power source.')
    const regression=plan?this.memory.matchingRegression(config,plan.guid):undefined
    this.phase='Awaiting approval'
    if(!await approve(p.name+' · PID '+pid+' · '+cmd.warmup+' s warm-up, '+cmd.duration+' s measurement. '+(plan?
      'Temporarily switch from '+config.original+' to '+plan.name+' ('+plan.guid+'). Heat, noise and power use can change. APX will attempt verified restoration.':'Current settings will be retained.')+
      (regression?'\n\nOptimization Memory warning: '+plan?.name+' previously regressed this game and matching hardware/objective by '+(regression.observed.averageFpsChange==null?'an unavailable FPS amount':regression.observed.averageFpsChange.toFixed(1)+'% average FPS')+'. The prior result was measured '+Math.max(0,Math.floor((Date.now()-(regression.lastValidatedAt??Date.now()))/86400000))+' days ago. You can still choose to retest it.':'')+
      ' Use only where PresentMon is permitted. Return to gameplay immediately.')) {this.phase='Declined';return}
    if(this.cancelled) return
    const run:LabRun={sessionId:this.boost.snapshot().sessions.find(s=>!s.endedAt&&s.profileId===p.id)?.id,id:randomUUID(),at:Date.now(),config,plan,pid,status:'running',restoration:'none',samples:[]}
    this.runs=[...this.runs.slice(-99),run]
    try {
      this.phase='Checking conditions'
      await this.persist()
      const check=await this.context(this.studio,p,cmd.duration,cmd.warmup,pid,{target:config.objective,displayId:config.targetDisplayId})
      const current=(await this.studio.getRigGameProfiles()).find(v=>v.id===p.id)
      if(JSON.stringify(current)!==JSON.stringify(p))throw Error('Game profile changed during approval')
      if(mismatches(config,check.config).length || this.boost.busy || this.identity(p)!==pid || this.cancelled) throw Error('Conditions changed')
      if(plan){
        const before=this.studio.sampleBoost(true,'Lab')?.samples.at(-1)
        if(!before || Date.now()-before.at>4000 || before.thermalThrottle || before.powerThrottle || pressure([before]).suspected.includes('thermal pressure'))
          throw Error('Hardware guard requires fresh readings without known thermal or power constraints.')
        run.transaction='windows:power-plan:'+randomUUID()
        run.restoration='pending'
        await this.persist()
        if(this.cancelled || this.identity(p)!==pid) {run.restoration='none'; throw Error('Test stopped before apply')}
        run.attemptedAt=Date.now()
        const tx=await this.service.switchPowerPlan(plan,Date.now(),config.original,run.transaction)
        if(tx.status!=='verified'||tx.id!==run.transaction) throw Error('Plan verification failed')
        run.applied=true;run.verifiedAt=Date.now()
      }
      await this.measure(run,p)
      const end=await this.context(this.studio,p,cmd.duration,cmd.warmup,pid,{target:config.objective,displayId:config.targetDisplayId})
      if(this.identity(p)!==pid || JSON.stringify((await this.studio.getRigGameProfiles()).find(v=>v.id===p.id))!==JSON.stringify(p))throw Error('Game or profile changed during measurement')
      if(end.config.original!==(plan?.guid??config.original) || mismatches(config,{...end.config,original:config.original}).length)
        throw Error('Configuration changed during measurement.')
      run.status='review'
    } catch(error){
      run.status=this.cancelled?'cancelled':'failed'
      run.detail=error instanceof Error?error.message:'Capture failed'
    } finally {
      this.phase='Restoring'
      if(run.restoration==='pending') await this.restore(run)
      if(this.cancelled) run.status='cancelled'
      run.endedAt=Date.now()
      if(run.restoration==='conflict') run.status='failed'
      await this.persist()
      this.phase=run.status
    }
  }
  private identity(p:RigGameProfile){
    const live=this.boost.snapshot().sessions.filter(s=>!s.endedAt)
    const s=live[0]
    if(live.length!==1 || !s || s.profileId!==p.id || s.pids.length!==1 || !['game-detected','monitoring'].includes(s.state) || !this.boost.fresh)
      throw Error('Run one game with one matching process and no active change.')
    return s.pids[0]!
  }
  private async measure(run:LabRun,p:RigGameProfile) {
    const series=new FrameSeries(Infinity,run.config,typeof run.config.target==="number"?run.config.target:null,undefined,run.config.duration)
    let start=0
    const launch=Date.now()
    let lastFrame=launch, lastCount=0
    const capture=captureFrames(run.pid,series,()=>{start=Date.now()})
    if(!capture) throw Error('Signed PresentMon unavailable')
    try {
      while(true){
        if(this.cancelled || this.identity(p)!==run.pid) throw Error('Cancelled or game changed')
        if(!start && Date.now()-launch>12000) throw Error('PresentMon unavailable or access denied')
        const elapsed=start?(Date.now()-start)/1000-run.config.warmup:-run.config.warmup
        const actual=series.progress()
        if(series.invalid)throw Error(series.invalid)
        if(actual.frames!==lastCount){lastFrame=Date.now();lastCount=actual.frames}
        if(elapsed>10 && Date.now()-lastFrame>10000)throw Error('No recent PresentMon frames. Check the target and collection permissions.')
        if(this.progress)Object.assign(this.progress,actual,{samples:run.samples.length})
        this.phase=!start?'Checking provider':elapsed<0?'Warming up':'Measuring'
        this.remaining=Math.max(0,Math.ceil(elapsed<0?-elapsed:run.config.duration-actual.seconds))
        const data=this.studio.sampleBoost(true,'Lab')
        const s=data?.samples.at(-1)
        if(!s || Date.now()-s.at>4000) throw Error('Telemetry stale')
        if(run.plan && (s.thermalThrottle || s.powerThrottle || pressure([s]).suspected.includes('thermal pressure'))) throw Error('Hardware guard stopped the test.')
        if(elapsed>=0 && s.at>=start+run.config.warmup*1000 && s.at!==run.samples.at(-1)?.at)
          run.samples.push({...s,appCpu:data?.cpu,appMemory:data?.memory})
        if(elapsed>=run.config.duration) break
        await wait(500)
      }
    } finally {
      this.phase='Finishing capture'
      await capture.stop()
      run.measurement=series.measurementQuality()
      const partial=series.summary()
      if(partial)run.frames={...partial,current:null}
      if(start&&run.sessionId){
        const from=start+run.config.warmup*1000,to=from+run.config.duration*1000
        const guard=this.boost.snapshot().sessions.find(s=>s.id===run.sessionId)?.report?.frames?.guard
        if(guard)run.guardEvents=guard.events.filter(e=>e.at>=from&&e.at<=to)
      }
    }
    if(this.progress)Object.assign(this.progress,series.progress(),{samples:run.samples.length})
    const f=run.frames
    if(f){
      const baseline=run.plan?this.runs.filter(v=>v.id!==run.id&&v.status==='accepted'&&!!v.frames&&!mismatches(v.config,run.config).length&&!v.plan).at(-1):undefined
      const baselineWatts=baseline?.samples.map(s=>s.gpuPowerWatts).filter((v):v is number=>typeof v==='number'&&v>0)??[]
      const baselineFpsPerWatt=baseline&&baselineWatts.length>=5?baseline.frames!.average/(baselineWatts.reduce((a,b)=>a+b,0)/baselineWatts.length):null
      run.objectiveEvaluation=evaluateObjective({target:run.config.objective??'uncapped',frames:run.frames,gpuPowerWatts:run.samples.map(s=>s.gpuPowerWatts),baselineFpsPerWatt,
        baselineGraphics:baseline?.config.conditions.graphics,currentGraphics:run.config.conditions.graphics,baselineAverageFps:baseline?.frames?.average,baselineP99Ms:baseline?.frames?.p99,performanceGoal:run.config.goal,measurementComplete:true})
    } else run.objectiveEvaluation=evaluateObjective({target:run.config.objective??'uncapped',frames:null,measurementComplete:true})
    if(series.invalid || !f || Math.abs(f.seconds/run.config.duration-1)>.02 || run.samples.length<run.config.duration*.6)
      throw Error(series.invalid||'Insufficient coverage. Require 98% time coverage and fresh telemetry.')
    if(f.count<1000)run.detail='Short sample. Saved available metrics only. Choose a longer duration for comparison.'
  }
}

function sampleMeans(samples:LabSample[]):LabSample[]{
  if(!samples.length)return []
  const mean=(k:keyof LabSample)=>{
    const values=samples.map(s=>s[k]).filter((v):v is number=>typeof v==='number'&&Number.isFinite(v))
    return values.length?values.reduce((a,b)=>a+b,0)/values.length:null
  }
  return [{at:samples[0]!.at,thermalThrottle:samples.some(s=>s.thermalThrottle),powerThrottle:samples.some(s=>s.powerThrottle),cpuPercent:mean('cpuPercent'),gpuPercent:mean('gpuPercent'),memoryUsedBytes:mean('memoryUsedBytes'),
    memoryTotalBytes:mean('memoryTotalBytes'),gpuTemperatureC:mean('gpuTemperatureC'),gpuPowerWatts:mean('gpuPowerWatts'),
    appCpu:mean('appCpu'),appMemory:mean('appMemory'),diskActivePercent:mean('diskActivePercent'),vramUsedBytes:mean('vramUsedBytes'),vramTotalBytes:mean('vramTotalBytes')}]
}
