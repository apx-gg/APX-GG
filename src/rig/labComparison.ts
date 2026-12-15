import { evidence } from './evidence.ts'
import { comparable, type LabRun, type LabSample } from './lab.ts'
import { receipt } from './receipt.ts'

export type LabOutcome = 'Measurable improvement' | 'No clear difference' | 'Performance regression'
  | 'Insufficient evidence' | 'Incompatible benchmark conditions'
export type LabComparison = {
  at:number
  action:string
  outcome:LabOutcome
  reasons:string[]
  pairs:{baseline:string;optimized:string;change:number;baselineQuality?:string;optimizedQuality?:string}[]
  metrics:ReturnType<typeof receipt>
  mean:number|null
  deviation:number|null
  margin:number|null
  objective?:import('./targets.ts').Target
  baselineEvaluation?:import('./targets.ts').ObjectiveEvaluation
  optimizedEvaluation?:import('./targets.ts').ObjectiveEvaluation
}

export function utilization(sample:LabSample|undefined, type:'memory'|'vram'){
  const used=type==='memory'?sample?.memoryUsedBytes:sample?.vramUsedBytes
  const total=type==='memory'?sample?.memoryTotalBytes:sample?.vramTotalBytes
  return used!=null && total!=null && total>0 && Number.isFinite(used) && Number.isFinite(total) ? 100*used/total : null
}

// Compare independent pairs, never individual frames as if they were separate trials.
export function compareLab(runs:LabRun[],anchor:LabRun,now=Date.now()):LabComparison|undefined{
  const history=runs.filter(r=>r.status==='accepted' && r.config.profileId===anchor.config.profileId && r.frames)
  const test=anchor.plan?anchor:history.filter(r=>r.plan).at(-1)
  if(!test?.plan)return
  const action=test.plan
  const candidates=history.filter(r=>!r.plan || (r.plan.guid===action.guid && r.plan.name===action.name))
  const result=evidence(candidates,anchor.config,action.guid,true,now)
  const pairs=result.pairs
  const metrics=receipt(result)
  for(const kind of ['memory','vram'] as const){
    const mean=(side:'base'|'test')=>{
      const values=pairs.map(p=>utilization(p[side].samples[0],kind))
      return values.length && values.every((v):v is number=>v!=null)?values.reduce((a,b)=>a+b,0)/values.length:null
    }
    const base=mean('base'),optimized=mean('test')
    metrics.push({label:kind==='memory'?'Memory %':'VRAM %',base,test:optimized,difference:base!=null&&optimized!=null?optimized-base:null})
  }
  const n=pairs.length
  const mean=n?result.gain:null
  const deviation=n>=2?Math.sqrt(pairs.reduce((sum,p)=>sum+(p.gain-result.gain)**2,0)/(n-1)):null
  // Conservative two-sided 95% Student t multiplier for all n >= 3 (df >= 2).
  const margin=n>=3 && deviation!=null?4.303*deviation/Math.sqrt(n):null
  let outcome:LabOutcome='Insufficient evidence'
  const reasons:string[]=[]
  const partner=pairs.find(p=>p.base.id===anchor.id || p.test.id===anchor.id)
  if(!partner){
    const other=anchor.plan?history.filter(r=>!r.plan).at(-1):test
    if(other){
      const issues=anchor.plan?comparable(other,anchor):comparable(anchor,other)
      if(Math.abs(anchor.at-other.at)>86400000)issues.push('more than 24 hours apart')
      if(issues.includes('incomplete or unreviewed capture'))reasons.push('At least 1,000 measured intervals per run are required. Choose a longer duration.')
      else if(issues.length){outcome='Incompatible benchmark conditions';reasons.push(...issues)}
      else reasons.push('No unused matching run in the current evidence window.')
    }else reasons.push('Record and accept a matching baseline.')
  }else if(n<3){
    reasons.push('At least three separate matched pairs are required.')
  }else if(mean!=null && margin!=null){
    outcome='No clear difference'
    if(mean-margin>2 && pairs.every(p=>p.low>=-2 && p.p99<=2)) outcome='Measurable improvement'
    else if(mean+margin< -2)outcome='Performance regression'
    else reasons.push('The spread overlaps the ±2% band or frame consistency declined.')
  }
  const summary={at:now,action:action.name,outcome,reasons}
  if(!partner)return {...summary,pairs:[],metrics:[],mean:null,deviation:null,margin:null}
  return {...summary,pairs:pairs.map(p=>({baseline:p.base.id,optimized:p.test.id,change:p.gain,baselineQuality:p.base.frames?.quality,optimizedQuality:p.test.frames?.quality})),metrics,mean,deviation,margin,
    objective:anchor.config.objective,baselineEvaluation:partner.base.objectiveEvaluation,optimizedEvaluation:partner.test.objectiveEvaluation}
}
