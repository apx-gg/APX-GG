import {appendDecision,grantLifetime,permitted,validGrant,type Grant,type Decision,type EngineCommand} from '../../src/rig/decision.ts'
import type {RigAdaptiveService} from './RigAdaptiveService.ts'
import {accumulate,type ActionLog,type Hardware} from '../../src/rig/receiptMetrics.ts'
import { randomUUID } from 'node:crypto'
import { captureFrames } from './RigFrames.js'
import {defaults,guardDefaults,guardMessage,shouldNotify} from '../../src/rig/frameGuard.js'
import {effectiveTarget, evaluateObjective, PerformanceStatusTracker, resolveDisplay, resolveTarget, type Target} from '../../src/rig/targets.js'
import { FrameSeries, pressure } from '../../src/rig/boostMetrics.js'
import type { RigResourceSample } from '../../src/rig/telemetry.js'
import type { SystemAuditPowerPlan } from '../../src/rig/systemAudit.js'
import path from 'node:path'
import { readRecoverableJson, writeRecoverableJson } from './studioConfigFile.js'
import type { RigGameProfile } from '../../src/rig/gameProfiles.js'
import { RigGameBoostCoordinator, type RigGameBoostSnapshot, type RigGameSession } from '../../src/rig/gameBoost.js'
import type { RigProcessMonitor } from './RigProcessMonitor.js'
import type { OptimizationTransaction } from '../../src/rig/optimizationActions.js'

type Proposal = { scope?:string;valid?:()=>boolean;evidence?:Partial<Decision>; comparison?:ReturnType<typeof import('../../src/rig/receipt.js').receipt>; plan: SystemAuditPowerPlan; original: string; reason: string }
const key = (p: RigGameProfile) => JSON.stringify([p.id, p.performanceGoal, p.executableNames,p.target,p.conditions,p.displayId,p.primaryExecutablePath])
const signature = (p: Proposal) => JSON.stringify([p.original, p.plan.guid, p.plan.name,p.scope])

export type RigGameBoostActions = {
  engine?:RigAdaptiveService
  notifyGuard?:(body:string)=>void
  receipts?:(sessions:RigGameSession[])=>void
  workloads?:()=>string[]
  labBusy?:()=>boolean
  sample?: (active: boolean) => { machine?:Hardware;hz?:number; displays?:{id:string;label:string;refreshRate:number;primary:boolean}[]; samples: RigResourceSample[]; cpu?: number | null; memory?: number | null } | undefined
  apply?: (proposal: Proposal, id: string, allowed:()=>boolean, verifying:()=>void) => Promise<OptimizationTransaction>
  history?: () => Promise<OptimizationTransaction[]>
  restorePowerPlan: (transactionId: string, approvedAt: number) => Promise<OptimizationTransaction>
}

export class RigGameBoostService {
  private readonly coordinator = new RigGameBoostCoordinator()
  private readonly file: string
  private readonly monitor: RigProcessMonitor
  private readonly actions: RigGameBoostActions
  private grants = new Map<string, Grant>()
  private reviewing=new Set<string>()
  reviewingProfile(id:string,value:boolean){
    if(value)this.reviewing.add(id)
    else this.reviewing.delete(id)
  }
  private readings=new Map<string,RigResourceSample[]>()
  private log(id:string,detail:Pick<Decision,'phase'|'reason'>&Partial<Decision>){
    const engine=this.actions.engine
    if(!engine)return
    const session=this.coordinator.snapshot().sessions.find(s=>s.id===id)
    if(!session)return
    const history=session.report?.decisions
    const decisions=appendDecision(history,{authorized:false,...detail,at:Date.now(),mode:engine.mode})
    if(decisions!==history)this.coordinator.record(id,{decisions})
  }
  evidenceChanged(){
    this.actions.engine?.invalidate()
    for(const s of this.coordinator.snapshot().sessions)if(!s.endedAt&&!s.appliedActions.length)
      this.log(s.id,{phase:'Maintaining configuration',reason:'Benchmark evidence changed. Rechecking eligibility before recommending any action.'})
  }
  async control(command:EngineCommand){
    const engine=this.actions.engine
    if(!engine)throw Error('Engine unavailable')
    engine.change(command)
    if('revoke' in command){
      const profile=this.profiles.find(p=>p.id===command.revoke)
      if(profile)this.grants.delete(key(profile))
    }
    if(engine.disabled)this.grants.clear()
    for(const s of this.coordinator.snapshot().sessions)if(!s.endedAt){
      this.log(s.id,{phase:s.appliedActions.length?'Monitoring outcome':'Maintaining configuration',
        reason:engine.disabled?'New actions disabled and grants revoked. Existing restoration remains available.':
          'revoke' in command?'Authorization revoked.':'Engine mode changed. Eligibility must be checked again.'})
    }
    await this.persist()
  }
  async preview(id:string,profile:RigGameProfile){
    const engine=this.actions.engine
    const read=()=>{
      const live=this.coordinator.snapshot().sessions.filter(s=>!s.endedAt)
      const session=live[0]
      if(!this.fresh||this.closing||live.length!==1||!session||!['monitoring','game-detected','preparing'].includes(session.state)||session.id!==id||session.pids.length!==1||
        !this.profiles.some(p=>key(p)===key(profile)))return
      return {session,samples:this.readings.get(id)??[]}
    }
    const current=read()
    if(!current)return null
    if(!engine)return null
    return engine.evaluate(profile,read,d=>this.log(id,d))
  }
  review(id:string,proposal:Proposal){
    this.log(id,{...proposal.evidence,phase:'Awaiting authorization',reason:proposal.reason})
  }
  decline(id:string){
    this.monitoringOnly.add(id)
    this.log(id,{phase:'Maintaining configuration',reason:'The user declined the change. Monitoring only.'})
  }
  private captures = new Map<string, {pid: number; fps:number|null; objective:Target; limits:string; series:FrameSeries; stream: ReturnType<typeof captureFrames>}>()
  private guard=guardDefaults
  private lastAlert=0
  private checkpoint=0
  private statusTrackers = new Map<string, PerformanceStatusTracker>()
  private attempted = new Set<string>()
  private applying?: Promise<RigGameSession | null>
  private drains = new Set<Promise<void>>()
  private closing = false
  private monitoringOnly = new Set<string>()
  private profiles: RigGameProfile[] = []
  private globalTarget: Target = 'uncapped'
  private globalDisplayId: string | null = null
  private lastDetection = Date.now()
  private timer?: NodeJS.Timeout
  private queue: Promise<unknown> = Promise.resolve()
  private restoring = new Map<string, Promise<RigGameSession | null>>()
  private readonly unsubscribe: () => void

  constructor(userDataPath: string, monitor: RigProcessMonitor, actions: RigGameBoostActions) {
    this.file = path.join(userDataPath, 'rig-game-sessions.json')
    this.monitor = monitor
    this.actions = actions
    this.unsubscribe = monitor.subscribe(snapshot => {
      if (!snapshot.available || snapshot.stale) return
      this.lastDetection = Date.now()
      const result = this.coordinator.update(this.profiles, snapshot.processes, snapshot.sampledAt ?? Date.now())
      this.sample(result.snapshot.sessions)
      if (result.changed.length) {
        void this.persist()
        for (const session of result.changed) if (session.appliedActions.length && ['restoring','recovery-required'].includes(session.state)) void this.restoreSession(session.id)
      }
    })
  }

  async initialize() {
    const raw = await readRecoverableJson(this.file)
    if (raw && typeof raw === 'object' && 'sessions' in raw) this.coordinator.restorePersisted((raw as { sessions: unknown }).sessions)
    if(raw&&typeof raw==='object'&&'engine' in raw)this.actions.engine?.restore(raw.engine)
    this.grants.clear()
    if (raw && typeof raw === 'object' && 'grants' in raw && Array.isArray(raw.grants)) {
      for (const pair of raw.grants) if (Array.isArray(pair) && typeof pair[0] === 'string' && validGrant(pair[1])) this.grants.set(pair[0], pair[1])
    }
    await this.persist()
    for (const session of this.coordinator.snapshot().sessions) if (session.state === 'recovery-required' && session.appliedActions.length) {
      await this.restoreSession(session.id)
    }
  }

  setProfiles(profiles: readonly RigGameProfile[], globalTarget:Target='uncapped', globalDisplayId:string|null=null,guard=guardDefaults) {
    if(globalTarget!==this.globalTarget||globalDisplayId!==this.globalDisplayId||
      JSON.stringify(this.profiles.map(key))!==JSON.stringify(profiles.map(key)))this.actions.engine?.invalidate()
    this.guard=guard
    this.profiles = structuredClone([...profiles])
    this.globalTarget=globalTarget;this.globalDisplayId=globalDisplayId
    for (const id of this.grants.keys()) if (!profiles.some(p => key(p) === id && p.autoBoostApproved && p.allowPlan !== false)) {
      this.grants.delete(id)
      void this.persist()
    }
    this.monitor.setGameNames?.(this.profiles.flatMap(p=>p.executableNames))
    const active = this.profiles.length > 0
    this.monitor.setActive(active, 'game-boost')
    if (active && !this.timer) {
      this.lastDetection = Date.now()
      this.timer = setInterval(() => {
        this.monitor.setActive(true, 'game-boost')
        if (Date.now() - this.lastDetection <= 15000) return
        for (const session of this.snapshot().sessions) {
          if (!session.endedAt && session.state !== 'restoring') void this.stop(session.profileId,true)
        }
      }, 4_000)
      this.timer.unref()
    } else if (!active && this.timer) {
      clearInterval(this.timer); this.timer = undefined
      const result = this.coordinator.update([], this.monitor.snapshot().processes)
      this.sample([])
      for (const s of result.changed) if (s.appliedActions.length) void this.restoreSession(s.id)
      if (result.changed.length) void this.persist()
    }
  }

  private sample(sessions: RigGameSession[]) {
    const live = sessions.filter(s => ['game-detected','monitoring','preparing','boost-active'].includes(s.state))
    for(const id of this.statusTrackers.keys())if(!live.some(s=>s.id===id))this.statusTrackers.delete(id)
    const engine=this.actions.engine
    engine?.prune(live.map(s=>s.id))
    for(const id of this.readings.keys())if(!live.some(s=>s.id===id))this.readings.delete(id)
    const processData=this.monitor.snapshot()
    const data = this.actions.sample?.(!!live.length)
    for (const [id, capture] of this.captures) {
      if (live.some(s => s.id === id && s.pids.length === 1 && s.pids[0] === capture.pid && this.profiles.find(p => p.id === s.profileId)?.collectFrames)) continue
      if (capture.stream) {
        this.coordinator.record(id, { ...capture.stream.read(), provider: 'Capture ended' })
        const stream = capture.stream
        const drain = stream.stop().then(async () => {
          // Never overwrite a new capture when a process or profile changes.
          if (this.captures.has(id) || !this.snapshot().sessions.some(s => s.id === id && !['monitoring','game-detected','preparing','boost-active'].includes(s.state))) return
          const { frames } = stream.read()
          if (frames) {
            this.coordinator.record(id, { frames: { ...frames, current: null }, provider: 'Capture ended' })
            await this.persist()
          }
        }).catch(error => console.error('Unable to finalize Game Boost metrics', error))
        this.drains.add(drain)
        void drain.finally(() => this.drains.delete(drain))
      }
      this.captures.delete(id)
    }
    for (const id of this.monitoringOnly) if (!live.some(s => s.id === id)) this.monitoringOnly.delete(id)
    for (const id of this.attempted) if (!live.some(s => s.id === id)) this.attempted.delete(id)
    for (const session of live) {
      const profile = this.profiles.find(p => p.id === session.profileId)
      if (!profile || !data) continue
      const samples = data.samples.filter(s => s.at >= session.startedAt)
      this.readings.set(session.id,samples)
      const context=accumulate(session.report?.context,samples,this.actions.workloads?.(),session.startedAt)
      context.machine??={...data.machine,conditions:profile.conditions}
      const observations = pressure(samples)
      const last = session.report?.overhead
      const n = last?.samples ?? 0
      const overhead = data.cpu != null && data.memory != null ? { samples: n+1,
        cpu: ((last?.cpu ?? 0)*n + data.cpu)/(n+1), memory: ((last?.memory ?? 0)*n + data.memory)/(n+1) } : last
      const objective=effectiveTarget(profile.target,this.globalTarget)
      const selected=profile.displayId??this.globalDisplayId
      const display=resolveDisplay(data.displays??[],selected)
      const fps=resolveTarget(objective,display.display?.refreshRate)
      const limits=JSON.stringify([profile.guard??defaults,this.guard.enabled,this.guard.minimum,this.guard.retention,this.guard.sensitivity])
      const prior=this.captures.get(session.id)
      if(prior&&prior.limits!==limits){
        prior.series.configureGuard(profile.guard??defaults,this.guard)
        prior.limits=limits
      }
      // Preserve the diagnostic timeline while resetting objective-specific metrics.
      if(prior && (prior.fps!==fps || prior.objective!==objective)){
        prior.series.retarget(objective,fps)
        prior.fps=fps;prior.objective=objective
        this.statusTrackers.delete(session.id)
      }
      if (profile.collectFrames && session.pids.length === 1 && !this.captures.has(session.id)) {
        const pid = session.pids[0]!
        const series=new FrameSeries(6000,undefined,fps,this.guard.enabled?profile.guard??defaults:undefined,undefined,this.guard)
        series.retarget(objective,fps)
        this.captures.set(session.id, { pid, fps, objective, limits,series, stream: captureFrames(pid,series) })
      }
      const capture = this.captures.get(session.id)
      const other=processData.processes.filter(p=>p.pid!==capture?.pid&&p.cpuPercent!=null)
      const game=processData.processes.find(p=>p.pid===capture?.pid)
      capture?.series.setForeground(game?.foreground!==false)
      capture?.series.correlate(samples.map(s=>({...s,...(Math.abs(Date.now()-s.at)<1200?{
        backgroundCpu:other.length&&Math.abs((processData.sampledAt??0)-s.at)<1200?Math.max(...other.map(p=>p.cpuPercent!)):null
      }:{})})))
      capture?.series.addPowerSamples(samples)
      const frameResult=capture?.stream?.read()??{frames:null,provider:!profile.collectFrames?'Frame capture off':'PresentMon unavailable'}
      const g=frameResult.frames?.guard
      if(g&&shouldNotify(g,session.report?.frames?.guard?.total??0,this.guard,this.lastAlert,Date.now())){
        this.lastAlert=Date.now()
        this.actions.notifyGuard?.(session.gameName+' · '+guardMessage(g))
      }
      const objectiveEvaluation=evaluateObjective({target:objective,frames:frameResult.frames,
        gpuPowerWatts:samples.map(s=>s.gpuPowerWatts),performanceGoal:profile.performanceGoal,
        monitoringAvailable:!profile.collectFrames||/unavailable|off|access denied|multiple processes|stopped/i.test(frameResult.provider) ? false : undefined})
      const tracker=this.statusTrackers.get(session.id)??new PerformanceStatusTracker()
      this.statusTrackers.set(session.id,tracker)
      const stale=!!frameResult.frames&&frameResult.frames.current==null
      const rawStatus=objectiveEvaluation.status
      const uncertain=stale||['collecting','insufficient','unavailable'].includes(rawStatus)
      if(uncertain)this.statusTrackers.delete(session.id)
      const stabilized=stale?'insufficient':uncertain?rawStatus:tracker.update(rawStatus)
      const statusText:Record<string,string>={collecting:'Collecting performance data.',meeting:'Meeting your target.',occasional:'Occasionally falling below target.',below:'Consistently below target.',insufficient:'Insufficient measurement data.',unavailable:'Performance monitoring unavailable.'}
      objectiveEvaluation.status=stabilized
      const objectiveDetail=objectiveEvaluation.message
      const standard=statusText[stabilized]??objectiveDetail
      objectiveEvaluation.message=stale?'Insufficient measurement data. Waiting for recent presentations.':rawStatus!==stabilized||objectiveDetail===standard?standard:`${standard} ${objectiveDetail}`
      this.coordinator.record(session.id, { context,lastSeen:Date.now(),observations, overhead,
        hardware: samples.map(s => ({cpu: s.cpuPercent, gpu: s.gpuPercent ?? null})),
        ...frameResult, measurement:capture?.series.measurementQuality(), objective: { target:objective, displayId:display.display?.id??null, displayName:display.display?.label??null, refreshRate:display.display?.refreshRate??null, displayResolution:display.source }, objectiveEvaluation })
      if(engine){
        const now=Date.now(),report={...session.report,...frameResult,objectiveEvaluation,lastSeen:now,observations,objective:{target:objective,displayId:display.display?.id??null,displayName:null,refreshRate:null,displayResolution:display.source}}
        const current={...session,report}
        const last=session.report?.decisions?.at(-1)
        if(session.appliedActions.length){
          const verified=session.report?.actions?.at(-1)?.verifiedAt
          const event=g?.events.find(e=>e.afterPlan||verified&&e.kind==='degradation'&&e.at-e.duration>=verified)
          if(event&&!session.report?.decisions?.some(d=>d.guardAt===event.at)){
            this.log(session.id,{phase:'Monitoring outcome',guardAt:event.at,action:report.plan,authorized:true,
              reason:'A sustained drop followed the verified change. Timing alone cannot establish cause. Review restoration and retest in the Lab.'})
            void this.persist()
          }
        }else{
          if(this.reviewing.has(session.id)||this.applying)continue
          const blocked=live.length!==1||session.pids.length!==1?'Multiple game identities prevent execution.':
            sessions.some(s=>s.appliedActions.length&&s.restoreStatus!=='verified')?'Another change is active or needs recovery.':
            this.monitoringOnly.has(session.id)?'Monitoring only for this session.':
            engine.block(current,samples,now)??(!observations.eligible&&profile.performanceGoal!=='battery-efficiency'?'No sustained isolated CPU pressure supports a plan change.':null)
          if(blocked){
            if(!last||last.reason!==blocked||last.mode!==engine.mode)this.log(session.id,{
              phase:blocked.includes('coverage')||blocked.includes('telemetry')?'Collecting evidence':'Maintaining configuration',reason:blocked})
          }
          if(engine.due(session.id,!!blocked,now)&&!this.attempted.has(session.id)){
            void this.preview(session.id,profile).then(async proposal=>{
              if(!proposal||!proposal.valid?.())return
              const grant=this.grants.get(key(profile))
              if(!session.autoApproved||!permitted(engine.mode,engine.disabled,false,signature(proposal),grant,Date.now())){
                this.review(session.id,proposal);return
              }
              if(this.monitoringOnly.has(session.id)||this.reviewing.has(session.id)||this.busy)return
              this.attempted.add(session.id)
              await this.execute(session.id,profile)
            }).catch(()=>this.log(session.id,{phase:'Maintaining configuration',reason:'Automatic execution was blocked. Review transaction history.'}))
          }
        }
      }
      if(Date.now()-this.checkpoint>30000){this.checkpoint=Date.now();void this.persist()}
    }
  }

  get fresh(){return this.monitor.snapshot().available && !this.monitor.snapshot().stale}
  get busy() {
    return !!this.applying || this.snapshot().sessions.some(s => s.appliedActions.length && s.restoreStatus !== 'verified')
  }

  execute(id: string, profile: RigGameProfile, preview?: Proposal, remember = false) {
    if (this.actions.labBusy?.() || this.busy || this.closing) throw new Error('Another change is active or needs recovery.')
    this.applying = this.applySelected(id, profile, preview, remember).finally(() => { this.applying = undefined })
    return this.applying
  }

  private async applySelected(id: string, profile: RigGameProfile, preview?: Proposal, remember = false) {
    const session = this.snapshot().sessions.find(s => s.id === id)
    if (!session || session.profileId !== profile.id || !this.actions.apply || !this.actions.engine) return null
    const engine=this.actions.engine
    const proposal=await this.preview(id,profile)
    const current = this.profiles.find(p => p.id === profile.id)
    const live = this.snapshot().sessions.filter(s => !s.endedAt)
    if (!proposal) return null
    if ((!preview && this.monitoringOnly.has(id)) || !current || current.allowPlan === false || key(current) !== key(profile) || this.closing
      || live.length !== 1 || live[0]?.id !== id || this.monitor.snapshot().stale
      || signature(proposal) !== (preview ? signature(preview) : this.grants.get(key(current))?.signature)) {
      this.log(id,{phase:'Maintaining configuration',reason:'Skipped because the session, approval or evidence changed.'})
      this.coordinator.record(id, {message: 'Skipped because the session, approval or evidence changed.'})
      return null
    }
    const allowed=()=>!this.closing&&!this.actions.labBusy?.()&&this.fresh&&this.profiles.includes(current)&&
      (!!proposal.valid?.()&&permitted(engine.mode,engine.disabled,!!preview,signature(proposal),this.grants.get(key(current)),Date.now())&&
        (!preview||!!preview.valid?.())&&(!!preview||!this.monitoringOnly.has(id)))
    if(!allowed()||live[0]?.report?.decisions?.at(-1)?.phase!=='Recommendation available'){
      this.log(id,{phase:'Maintaining configuration',reason:'Consent or eligibility expired. Review the current configuration.'})
      return null
    }
    if (!this.coordinator.approve(profile.id)) return null
    const tx = 'windows:power-plan:' + randomUUID()
    this.coordinator.attachAction(profile.id, tx, true)
    const action:ActionLog={id:tx,original:proposal.original,requested:proposal.plan.guid,name:proposal.plan.name,
      permission:preview?'Manual approval':'Previously authorized exact transition',attemptedAt:Date.now(),result:'pending'}
    const actions=[...(session.report?.actions??[]),action]
    this.log(id,{...proposal.evidence,phase:'Applying authorized action',authorized:true,reason:proposal.reason})
    this.coordinator.record(id,{actions,message:'Verifying temporary plan'})
    try {
      await this.persist()
      if (!this.profiles.includes(current) || this.monitor.snapshot().stale || this.closing || !this.snapshot().sessions.some(s => s.id === id && s.state === 'preparing')) throw new Error('Session ended')
      if(!allowed())throw Error('Eligibility changed')
      const result=await this.actions.apply(proposal,tx,allowed,()=>this.log(id,{phase:'Verifying configuration',authorized:true,action:proposal.plan.name,reason:'Reading back the active Windows plan.'}))
      if (result.id !== tx || result.status !== 'verified') throw new Error('Plan verification failed')
      action.result='verified';action.verifiedAt=Date.now()
      this.coordinator.record(id,{actions})
      if(remember&&preview&&current.autoBoostApproved&&allowed())this.grants.set(key(current),{signature:signature(proposal),expires:Date.now()+grantLifetime,plan:proposal.plan.name})
      this.coordinator.verified(id)
      engine.cooldown=Date.now()+120000
      this.log(id,{...proposal.evidence,phase:'Monitoring outcome',authorized:true,reason:'Windows verified the temporary plan. Monitoring for sustained changes.'})
      this.captures.get(id)?.series.applied(Date.now())
      this.coordinator.record(id, {plan: proposal.plan.name, message: proposal.reason,comparison:proposal.comparison})
      await this.persist()
      return this.snapshot().sessions.find(s => s.id === id) ?? null
    } catch (error) {
      const entry = (await this.actions.history?.())?.find(t => t.id === tx)
      this.log(id,{phase:entry?.status==='recovery-required'?'Recovery required':'Maintaining configuration',reason:'Application was interrupted or could not be verified. Check the transaction history.'})
      action.result=entry?.status??'No verified application'
      if(entry?.status==='rolled-back'||entry?.status==='unchanged')action.restoration=entry.status
      this.coordinator.record(id,{actions})
      if (!entry || ['rolled-back','unchanged'].includes(entry.status)) this.coordinator.release(id, tx)
      this.coordinator.record(id, { message: 'Plan change failed. Check optimization history.' })
      await this.persist()
      throw error
    }
  }

  snapshot(): RigGameBoostSnapshot {
    const engine=this.actions.engine
    const grants=this.profiles.flatMap(p=>{
      const g=this.grants.get(key(p))
      return validGrant(g)?[{profile:p.id,expires:g.expires,plan:g.plan}]:[]
    })
    return {...this.coordinator.snapshot(),grants:grants.map(g=>g.profile),engine:engine?{...engine.settings(),grants}:undefined}
  }
  async approve(profileId: string, transactionId?: string) {
    const result = this.coordinator.approve(profileId)
    if (!result) return null
    this.monitoringOnly.add(result.id)
    if (transactionId) this.coordinator.attachAction(profileId, transactionId)
    await this.persist()
    return this.snapshot().sessions.find(item => item.profileId === profileId && item.id === result.id) ?? result
  }
  async stop(profileId: string,interrupted=false): Promise<RigGameSession | null> {
    const result = this.coordinator.stop(profileId)
    if (!result) return null
    this.coordinator.record(result.id,{lifecycle:interrupted?'interrupted':'cancelled'})
    this.sample(this.snapshot().sessions)
    await this.persist()
    if (result.state === 'restoring') return this.restoreSession(result.id)
    return result
  }

  private restoreSession(sessionId: string): Promise<RigGameSession | null> {
    const existing = this.restoring.get(sessionId)
    if (existing) return existing
    const operation = this.performRestoration(sessionId).finally(() => this.restoring.delete(sessionId))
    this.restoring.set(sessionId, operation)
    return operation
  }

  private async performRestoration(sessionId: string): Promise<RigGameSession | null> {
    await this.applying?.catch(() => undefined)
    const session = this.snapshot().sessions.find(item => item.id === sessionId)
    if (!session || !session.appliedActions.length) return session ?? null
    this.log(sessionId,{phase:'Restoring configuration',reason:'Checking ownership before restoring the original plan.'})
    let outcome: 'verified' | 'conflict' = 'verified'
    const actions=session.report?.actions??[]
    for (const transactionId of [...session.appliedActions].reverse()) {
      const action=actions.find(a=>a.id===transactionId)
      try {
        if (this.actions.history) {
          const entry = (await this.actions.history()).find(t => t.id === transactionId)
          if(action&&entry)action.result=entry.status
          if (entry && ['rolled-back','unchanged'].includes(entry.status)){
            if(action)action.restoration=entry.status
            continue
          }
        }
        const restored = await this.actions.restorePowerPlan(transactionId, Date.now())
        if (restored.status !== 'verified') throw new Error('The restored Windows power plan was not verified.')
        if(action){action.restoration='verified';action.restoredAt=Date.now()}
      }
      catch(error){
        if(action)action.restoration=error instanceof Error&&error.message.includes('Windows power settings changed')?'External configuration conflict':'Verification failed or unavailable'
        outcome='conflict'
        break
      }
    }
    this.coordinator.record(sessionId,{actions,...(session.report?.lifecycle==='interrupted'&&outcome==='verified'?{lifecycle:'recovered' as const}:{})})
    this.log(sessionId,{phase:outcome==='verified'?'Maintaining configuration':'Recovery required',reason:outcome==='verified'?'Restoration checks completed.':'External change or failed verification. Review transaction history.'})
    const result = this.coordinator.finishRestoration(sessionId, outcome)
    await this.persist()
    return result
  }

  persist() {
    const operation = this.queue.then(async()=>{
      const sessions=this.coordinator.exportSessions()
      await writeRecoverableJson(this.file,{schemaVersion:3,engine:this.actions.engine?.settings(),grants:[...this.grants],sessions})
      this.actions.receipts?.(sessions)
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }

  async close() {
    this.closing = true
    this.unsubscribe()
    for(const session of this.snapshot().sessions)if(!session.endedAt&&session.state!=='restoring'){
      this.coordinator.record(session.id,{lifecycle:'interrupted'})
      this.coordinator.stop(session.profileId)
    }
    this.sample([])
    await this.applying?.catch(() => undefined)
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.monitor.setActive(false, 'game-boost')
    for (const session of this.snapshot().sessions) if (session.appliedActions.length && ['preparing', 'boost-active', 'monitoring', 'degraded', 'restoring'].includes(session.state)) {
      this.coordinator.stop(session.profileId)
      await this.restoreSession(session.id)
    }
    await Promise.all(this.drains)
    await this.persist().catch(() => undefined)
  }
}
