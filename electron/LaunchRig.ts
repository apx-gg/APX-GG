import type {Activity} from '../src/library/launch.ts'
import type {RigGameSession} from '../src/rig/gameBoost.ts'

// Receipt notifications already carry the Rig session. Never claim its transaction.
export function rigObservation(activity:Activity,rows:RigGameSession[],pid?:number){
 const previous=activity.session?.rig
 const matches=rows.filter(r=>r.profileId===activity.profile&&(previous?r.id===previous.id:
  activity.state==='Running'&&activity.started&&r.startedAt>=activity.started&&
  !r.endedAt&&pid!==undefined&&r.pids.length===1&&r.pids[0]===pid))
 if(matches.length!==1)return
 const r=matches[0]
 return {id:r.id,state:r.state,target:r.report?.objective?.target,guard:r.report?.frames?.guard?.total,
  transactions:r.appliedActions.length,restoration:r.restoreStatus,ended:!!r.endedAt}
}
