import { comparable, mismatches, type LabConfig, type LabRun } from './lab.ts'
export type Classification='untested'|'beneficial'|'inconclusive'|'performance regression'|'unsupported'|'requires revalidation'
export type Pair={base:LabRun;test:LabRun;gain:number;low:number;p99:number}
export type Evidence={status:Classification;pairs:Pair[];gain:number;reasons:string[]}
const day=86400000
export function evidence(runs:LabRun[],config:LabConfig,guid:string,supported=true,now=Date.now()):Evidence {
  const history=runs.filter(r=>r.config.profileId===config.profileId && r.status==='accepted' && r.frames)
  const tests=history.filter(r=>r.plan?.guid===guid)
  const reasons=new Set<string>()
  const fresh=(r:LabRun)=>{
    const differences=mismatches(config,r.config)
    for(const k of differences) reasons.add(k)
    if(now-r.at>30*day||r.at>now){reasons.add('age');return false}
    return !differences.length
  }
  const baselines=history.filter(r=>!r.plan&&fresh(r))
  const matched=tests.filter(fresh).sort((a,b)=>b.at-a.at)
  const pairs:Pair[]=[]
  for(const test of matched){
    baselines.sort((a,b)=>Math.abs(test.at-a.at)-Math.abs(test.at-b.at))
    const index=baselines.findIndex(base=>{
      const issues=comparable(base,test)
      for(const issue of issues)reasons.add(issue)
      return !issues.length && Math.abs(test.at-base.at)<=day
    })
    if(index<0)continue
    const base=baselines.splice(index,1)[0]!
    const a=base.frames!,b=test.frames!
    if(!a.low1||!b.low1||!a.p99||!a.average)continue
    pairs.push({base,test,gain:100*(b.average/a.average-1),low:100*(b.low1/a.low1-1),p99:100*(b.p99/a.p99-1)})
  }
  const gain=pairs.reduce((n,p)=>n+p.gain,0)/Math.max(1,pairs.length)
  let status:Classification='inconclusive'
  if(!supported)status='unsupported'
  else if(!tests.length)status='untested'
  else if(!matched.length)status='requires revalidation'
  else if(pairs.length>=2 && pairs.filter(p=>p.gain<=-3||p.low<=-5||p.p99>=5).length>=2)status='performance regression'
  else if(pairs.length>=3 && pairs.every(p=>p.gain>=3 && p.low>=-2 && p.p99<=2 &&
    (p.test.frames!.target?.percent??0)>=(p.base.frames!.target?.percent??0)-1))status='beneficial'
  if(matched.length>pairs.length) reasons.add('unmatched test or missing verified restore')
  if(pairs.length<3)reasons.add('fewer than three pairs')
  return {status,pairs,gain,reasons:[...reasons]}
}
