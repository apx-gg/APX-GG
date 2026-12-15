import {pressure} from '../../src/rig/boostMetrics.ts'
import {createHash} from 'node:crypto'
import {evaluateActions,liveBlock,modes,type Mode,type Decision,type EngineCommand} from '../../src/rig/decision.ts'
import type {RigGameSession} from '../../src/rig/gameBoost.ts'
import type {RigGameProfile} from '../../src/rig/gameProfiles.ts'
import type {RigResourceSample} from '../../src/rig/telemetry.ts'
import type {LabConfig,LabRun} from '../../src/rig/lab.ts'
import type {OptimizationMemorySnapshot} from '../../src/rig/optimizationMemory.ts'
import type {SystemAuditPowerPlan} from '../../src/rig/systemAudit.ts'

type Providers={
  platform?:string
  context:(p:RigGameProfile,pid:number)=>Promise<{config:LabConfig;plans:SystemAuditPowerPlan[]}>
  runs:()=>LabRun[];memory:()=>OptimizationMemorySnapshot;workloads:()=>string[]
  occupied:()=>boolean;pending:()=>Promise<boolean>
}
type Detail=Omit<Decision,'mode'|'at'|'authorized'>
const digest=(v:string)=>createHash('sha256').update(v).digest('hex')
export class RigAdaptiveService{
  private providers:Providers
  private stable=new Map<string,{since:number;last:number}>()
  private evaluating=false
  private epoch=0
  mode:Mode='Observe'
  disabled=false
  cooldown=0
  constructor(providers:Providers){this.providers=providers}
  settings(){return {mode:this.mode,disabled:this.disabled,cooldown:this.cooldown}}
  restore(value:unknown){
    const data=value as ReturnType<RigAdaptiveService['settings']>
    if(!data||!modes.includes(data.mode)||typeof data.disabled!=='boolean')return
    this.mode=data.mode;this.disabled=data.disabled
    this.cooldown=Number.isFinite(data.cooldown)?data.cooldown:0
  }
  change(command:EngineCommand){
    if(!command||typeof command!=='object'||Object.keys(command).length!==1)throw Error('Invalid engine control')
    if('mode' in command&&modes.includes(command.mode))this.mode=command.mode
    else if('disabled' in command&&typeof command.disabled==='boolean')this.disabled=command.disabled
    else if(!('revoke' in command&&typeof command.revoke==='string'))throw Error('Invalid engine control')
    this.invalidate()
  }
  invalidate(){this.epoch++;this.stable.clear()}
  prune(active:string[]){for(const id of this.stable.keys())if(!active.includes(id))this.stable.delete(id)}
  block(s:RigGameSession,samples:RigResourceSample[],now:number){
    if(this.disabled)return 'Emergency disable is on. New engine changes are blocked.'
    if(this.providers.occupied())return 'A benchmark or another transaction owns the configuration.'
    if(this.providers.workloads().length)return 'A protected workload is active. Continue monitoring only.'
    if(this.cooldown>now)return 'A recent transaction is cooling down. Maintain the current configuration.'
    const reason=liveBlock(s.report,samples,now)
    if(reason)return reason
    if(this.mode==='Observe')return 'Observe mode is monitoring only. Review the measured objective and Frame Guard timeline.'
    return null
  }
  // Called only on existing game telemetry events. Never schedule an independent timer.
  due(id:string,blocked:boolean,now:number){
    if(blocked){this.stable.delete(id);return false}
    const gate=this.stable.get(id)??{since:now,last:-Infinity}
    this.stable.set(id,gate)
    if(this.evaluating||now-gate.since<10000||now-gate.last<60000)return false
    gate.last=now
    return true
  }
  async evaluate(profile:RigGameProfile,read:()=>{session:RigGameSession;samples:RigResourceSample[]}|undefined,emit:(d:Detail)=>void){
    const initial=read(),epoch=this.epoch
    if(!initial||this.evaluating)return null
    const {session}=initial,pid=session.pids[0]
    const decline=(reason:string)=>{
      emit({phase:'Maintaining configuration',reason})
      return null
    }
    if(!pid||session.pids.length!==1)return decline('One identifiable game process is required.')
    const reason=this.block(session,initial.samples,Date.now())
    if(reason)return decline(reason)
    this.evaluating=true
    try{
      emit({phase:'Evaluating objectives',reason:'Checking target achievement and current hardware conditions.'})
      if(await this.providers.pending())return decline('Resolve pending Windows transactions first.')
      const {config,plans}=await this.providers.context(profile,pid)
      const fresh=read()
      if(this.epoch!==epoch||!fresh||fresh.session.pids[0]!==pid)return null
      emit({phase:'Evaluating objectives',reason:'Checking target achievement and current hardware conditions.'})
      const now=Date.now(),blocked=this.block(fresh.session,fresh.samples,now)
      if(blocked)return decline(blocked)
      const report=fresh.session.report
      if(config.objective!==report?.objective?.target||config.targetDisplayId!==report?.objective?.displayId||
        typeof config.target==='number'&&report?.frames?.target?.budget!==1000/config.target)
        return decline('The objective or display has changed. Collect a new measurement window.')
      emit({phase:'Evaluating eligible actions',reason:'Matching verified Windows transitions against local evidence.'})
      const memory=this.providers.memory()
      const result=evaluateActions({profile,config,plans,runs:this.providers.runs(),memory:memory.records,platform:this.providers.platform??process.platform,
        samples:fresh.samples,achievement:report?.frames?.rolling.target?.percent,now})
      const candidate=result.candidate
      const evidence={reason:result.reason,checks:result.checks,rejected:result.rejected.slice(0,12),
        runs:result.runs,memory:candidate?.memory,measuredAt:fresh.samples.at(-1)?.at,action:candidate?.plan.name}
      emit({...evidence,phase:candidate?'Recommendation available':'Maintaining configuration'})
      if(!candidate)return null
      const memoryDigest=digest(JSON.stringify(memory))
      return {...candidate,scope:digest(candidate.scope),evidence,
        valid:()=>{
          const current=read()
          return !!current&&current.session.pids[0]===pid&&this.epoch===epoch&&Date.now()-now<=15000&&
            (profile.performanceGoal==='battery-efficiency'||pressure(current.samples).eligible)&&
            !this.block(current.session,current.samples,Date.now())&&digest(JSON.stringify(this.providers.memory()))===memoryDigest
        }}
    }catch{return decline('The current configuration or evidence could not be verified. No change will be applied.')}
    finally{this.evaluating=false}
  }
}
