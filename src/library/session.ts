import type {Actions} from './profiles.ts'
export type Stage='Idle'|'Preparing'|'Awaiting confirmation'|'Launching'|'Awaiting game process'|'Active session'|'Degraded session'|'Finalizing'|'Restoring'|'Completed'|'Failed'|'Recovery required'
export type Effect=Exclude<keyof Actions,'capture'>
export type Change={finishedAt?:number;key:Effect;original:string;requested:string;verified?:string;at:number;outcome:'pending'|'released'|'manual override'|'failed'}
export type Capture={startedAt?:number;finalizedAt?:number;status:'Checking'|'Ready'|'Starting'|'Recording'|'Finalizing'|'Finalized'|'Unavailable'|'Review Studio';id?:string;replay:boolean;at:number}
export type RigObservation={id:string;state:string;target?:string|number;guard?:number;transactions:number;restoration:string;ended:boolean}
export type Session={named?:string;rig?:RigObservation;deferred?:number;plan?:Actions;primary?:boolean;capture?:Capture;id:string;stage:Stage;confirmed?:number;approved?:number;changes:Change[];issues:string[]}

// Never deserialize a grant or a capture stop handle from history.
export function interruptedSession(raw:unknown):Session|undefined{
 if(!raw||typeof raw!=='object')return
 const s=raw as Session
 if(typeof s.id!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(s.id))return
 const review=s.capture&&['Starting','Recording','Finalizing','Review Studio'].includes(s.capture.status)
 return {id:s.id,stage:review?'Recovery required':'Failed',changes:[],issues:[
  'Observation interrupted. Temporary process settings expired.',
  ...review?['Review the interrupted recording in Studio recovery before recording again.']:[]
 ]}
}
