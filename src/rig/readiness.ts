import {summarize} from './competition.ts'
export const checklist={
 gameplay:'Gameplay benchmarks · reviewed repeated closed and candidate runs with matching settings',
 overhead:'Resource overhead · capture APX and independent collector CPU and memory',
 restoration:'Optimization restoration · verify original, applied and restored settings, including recovery',
 protected:'Protected workloads · check voice, recording, replay, finalization, notifications and recovery',
 hardware:'Hardware compatibility · compare VRAM and sensor availability with trusted vendor tools',
 lifecycle:'Device lifecycle · restart, sleep, resume, disconnect and reconnect a display'
}
export type Item=keyof typeof checklist
export type Evidence={at:number;digest:string;note:string;result:'Operator pass'|'Failed';attested:true}
export type Progress={seen:boolean;items:Partial<Record<Item,Evidence>>}
export function parseProgress(raw:string|null,now=Date.now()):Progress{
 if(!raw)return {seen:false,items:{}}
 const input=JSON.parse(raw)
 if(typeof input?.seen!=='boolean'||!input.items||typeof input.items!=='object'||Array.isArray(input.items))throw Error('Invalid checklist')
 const items:Progress['items']={}
 for(const id of Object.keys(checklist) as Item[]){
  const v=input.items[id]
  if(!v)continue
  if(v.attested!==true||!Number.isSafeInteger(v.at)||v.at<1||v.at>now||
   typeof v.digest!=='string'||!/^([a-f0-9]{64})$/.test(v.digest)||!['Operator pass','Failed'].includes(v.result)||
   typeof v.note!=='string'||v.note.trim().length<20||v.note.length>500)throw Error('Invalid evidence')
  items[id]={at:v.at,digest:v.digest,note:v.note,result:v.result,attested:true}
 }
 return {seen:input.seen,items}
}
export function checkEvidence(id:Item,text:string){
 if(text.trim().length<40||/\b(synthetic|fixture|simulated|RigTimingControl)\b/i.test(text))throw Error('Attach an actual physical observation log, not a test fixture.')
 if(id==='gameplay'||id==='overhead'){
  const data=JSON.parse(text)
  if(data.schema!=='apx-competition-v1'||!Array.isArray(data.excluded)||data.excluded.length||
   !Number.isInteger(data.conditions?.blocks)||data.conditions.blocks<3||data.conditions.blocks>20||
   data.summary?.pairs!==data.conditions.blocks||!Array.isArray(data.summary.reasons)||data.summary.reasons.length||
   !Array.isArray(data.runs)||data.runs.length!==2*data.summary.pairs||
   summarize(data.runs,data.conditions).reasons.length||
   data.runs.some((r:{metrics:Record<string,number>;hash:string;meta:{control:boolean};review:{gameplayOnly:boolean}})=>
    !/^[a-f0-9]{64}$/.test(r.hash)||r.meta?.control!==false||r.review?.gameplayOnly!==true||!(r.metrics?.coverage>=98)||
    !(r.metrics?.fps>0)||id==='overhead'&&['collectorCpu','collectorMemory','apxCpu','apxMemory'].some(k=>!Number.isFinite(r.metrics[k]))))
    throw Error('A complete competitive report with reviewed physical runs is required.')
 }
}
