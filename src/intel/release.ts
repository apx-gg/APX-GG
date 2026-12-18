export const features=['patchAI','meta','competitive','ask','ecosystem','ingestion','notifications','scheduling'] as const
type Feature=typeof features[number]
export function policy(stage:string,settings:string){
 const levels=['development','internal','closed-beta','production']
 const rules=settings.split(',').map(v=>v.trim())
 return (feature:Feature)=>{
  if(!levels.includes(stage))return false
  const matches=rules.filter(r=>r.split('=')[0]===feature)
  if(matches.length!==1)return false
  const mode=matches[0].slice(feature.length+1)
  return mode==='enabled'||mode==='experimental'&&['development','internal'].includes(stage)
 }
}
const env=import.meta.env
const development=typeof window!=='undefined'&&import.meta.env.DEV
export const stage=env?.VITE_INTEL_STAGE??(development?'development':'disabled')
export const available=policy(stage,env?.VITE_INTEL_FEATURES??(development?'meta=experimental,competitive=experimental,ask=experimental,ecosystem=experimental,notifications=experimental':''))
export const gates=[
 ['Source coverage','32 registered endpoints across 15 games in clean-install audit. Live freshness unverified.'],
 ['Source authorization','Blocked pending provider rights and rate-limit review.'],
 ['AI accuracy','Simulation only. Live accuracy and citation review blocked.'],
 ['Hosted database','Disposable database only. Hosted upgrades and concurrency untested.'],
 ['Security','Local adversarial checks only. Hosted role and worker review required.'],
 ['Privacy','Local isolation fixtures only. Hosted deletion and revocation pending.'],
 ['Automation','Lease recovery tested locally. No hosted scheduler validation.'],
 ['Cost controls','Reservation simulations only. No billing reconciliation.'],
 ['Physical resources','Component samples only for Intel interactions. Gaming overhead untested.'],
 ['Ecosystem','Fixture integrations only. Gameplay Analysis unavailable.']
]
