import {join} from 'node:path'
import {readRecoverableJson,writeRecoverableJson} from './studioConfigFile.ts'
import {gameReceipt,labReceipt,type PerformanceReceipt} from '../../src/rig/performanceReceipt.ts'
import type {RigGameSession} from '../../src/rig/gameBoost.ts'
import type {LabRun} from '../../src/rig/lab.ts'

export type ReceiptCommand={remove:string}|{keep:number}
type Archive={keep:number;items:PerformanceReceipt[];deleted:string[]}
import {accumulate} from '../../src/rig/receiptMetrics.ts'
export class RigReceipts {
  stability(runs:import('../../src/rig/stability.ts').Run[]){
    this.collect('stability/',runs.filter(r=>r.result).map(r=>({id:r.id,version:r.result!,make:()=>({
     id:'stability/'+r.id,source:'Stability',profile:'stability',game:r.config.mode,start:r.start,end:r.end,state:r.result!,
     partial:r.result!=='Completed without detected errors',restoration:'No configuration changes',actions:[],
     context:accumulate(undefined,r.points,['Stability Lab'],r.start),note:(r.origin??'Legacy')+' · '+(r.verification?.rows.filter(s=>s.status==='Reported').length??'Unknown')+' reported sensors at preflight · '+r.coverage.toFixed(1)+'% coverage. No proof of absolute stability.'
    })})))
  }
  center(entries:import('../../src/rig/center.ts').CenterEntry[]){
    this.collect('center/',entries.map(e=>({id:String(e.at),version:JSON.stringify(e),make:()=>({
      id:'center/'+e.at,source:'Center',profile:e.profile??'system',game:e.action,start:e.at,end:e.end,state:e.result,
      partial:!e.end||!!e.recovery,context:accumulate(undefined,[]),restoration:e.recovery?'Review Windows configuration':e.result,
      actions:[{id:String(e.at),name:e.action,original:e.before,requested:e.requested,permission:'Manual confirmation',
        attemptedAt:e.at,verifiedAt:e.applied?e.end:undefined,result:e.result,restoration:e.recovery?'Review required':e.result}]
    })})))
  }
  private file:string
  private queue:Promise<void>=Promise.resolve()
  private state:Archive={keep:30,items:[],deleted:[]}
  private versions=new Map<string,string>()
  private error=false
  constructor(root:string){this.file=join(root,'rig-performance-receipts.json')}
  async initialize(){
    const saved=await readRecoverableJson(this.file) as Archive|null
    if(saved&&[10,30,60,100].includes(saved.keep)&&Array.isArray(saved.items)&&Array.isArray(saved.deleted))
      this.state={keep:saved.keep,items:saved.items.filter(r=>r?.id&&r.context?.totals&&Array.isArray(r.actions)).slice(0,saved.keep),deleted:saved.deleted}
  }
  private schedule(job:()=>Promise<void>){
    const task=this.queue.then(job)
    this.queue=task.catch(()=>{this.error=true;this.versions.clear()})
    return task
  }
  private async commit(next:Archive,privacy=false){
    await writeRecoverableJson(this.file,next)
    this.state=next
    if(privacy)await writeRecoverableJson(this.file,next)
    this.error=false
  }
  private collect(prefix:string,sources:{id:string;version:string;make:()=>PerformanceReceipt|undefined}[]){
    const ids=new Set(sources.map(s=>prefix+s.id))
    for(const id of this.versions.keys())if(id.startsWith(prefix)&&!ids.has(id))this.versions.delete(id)
    const changed=sources.filter(s=>this.versions.get(prefix+s.id)!==s.version)
    if(!changed.length)return
    for(const s of changed)this.versions.set(prefix+s.id,s.version)
    void this.schedule(async()=>{
      const deleted=this.state.deleted.filter(id=>!id.startsWith(prefix)||ids.has(id))
      const byId=new Map(this.state.items.map(r=>[r.id,r]))
      for(const s of changed){
        if(deleted.includes(prefix+s.id))continue
        const r=s.make()
        if(r){
          const previous=byId.get(r.id)
          if(r.source==='Gameplay'&&previous){
            for(const a of previous.actions)if(a.permission==='Manual Lab approval'&&!r.actions.some(v=>v.id===a.id))r.actions.push(a)
          }
          byId.set(r.id,r)
        }
      }
      // A Lab action can occur inside a longer gameplay capture. Keep its authorization
      // and restoration in both records without merging the measurements.
      for(const lab of byId.values()){
        if(lab.source!=='Lab'||!lab.session||!lab.actions.length)continue
        const game=byId.get('game/'+lab.session)
        if(!game||game.profile!==lab.profile)continue
        const actions=[...game.actions.filter(a=>!lab.actions.some(b=>a.id===b.id)),...lab.actions]
        if(JSON.stringify(actions)!==JSON.stringify(game.actions))byId.set(game.id,{...game,actions})
      }
      const sorted=[...byId.values()].sort((a,b)=>b.start-a.start)
      const items=sorted.slice(0,this.state.keep)
      for(const r of sorted.slice(this.state.keep))if(this.versions.has(r.id))deleted.push(r.id)
      if(items.length!==this.state.items.length||items.some((r,i)=>r!==this.state.items[i])||deleted.length!==this.state.deleted.length)
        await this.commit({...this.state,items,deleted})
    })
  }
  sessions(sessions:RigGameSession[]){
    this.collect('game/',sessions.filter(s=>s.endedAt).map(s=>({id:s.id,
      version:JSON.stringify([s.state,s.restoreStatus,s.endedAt,s.report?.lifecycle,s.report?.frames?.count,s.report?.decisions?.at(-1)?.at,s.report?.actions]),
      make:()=>gameReceipt(s)})))
  }
  benchmarks(runs:LabRun[]){
    this.collect('lab/',runs.filter(r=>r.status!=='running').map(r=>({id:r.id,
      version:JSON.stringify([r.status,r.restoration,r.endedAt,r.comparison?.at]),make:()=>labReceipt(r)})))
  }
  async flush(){await this.queue}
  async history(command?:ReceiptCommand){
    if(command!==undefined)await this.schedule(async()=>{
      const old=this.state
      if(command&&'remove' in command&&old.items.some(r=>r.id===command.remove)){
        await this.commit({...old,items:old.items.filter(r=>r.id!==command.remove),deleted:[...old.deleted,command.remove]},true)
      }else if(command&&'keep' in command&&[10,30,60,100].includes(command.keep)){
        const removed=old.items.slice(command.keep).map(r=>r.id)
        await this.commit({keep:command.keep,items:old.items.slice(0,command.keep),deleted:[...old.deleted,...removed]},true)
      }else throw Error('Invalid receipt request')
    })
    await this.flush()
    return {keep:this.state.keep,items:this.state.items,error:this.error}
  }
}
