import path from 'node:path'
import { createOptimizationMemoryRecord, deleteOptimizationMemoryRecord, emptyOptimizationMemory, invalidateOptimizationMemoryEnvironment, invalidateOptimizationMemoryExecutables, normalizeOptimizationMemory, performanceFingerprint, upsertOptimizationMemory, type OptimizationMemoryRecord, type OptimizationMemorySnapshot } from '../../src/rig/optimizationMemory.js'
import type { LabRun } from '../../src/rig/lab.js'
import { readRecoverableJson, writeRecoverableJson } from './studioConfigFile.js'

export class RigOptimizationMemory {
  private readonly file:string
  private data:OptimizationMemorySnapshot=emptyOptimizationMemory()
  private queue:Promise<unknown>=Promise.resolve()
  constructor(root:string){this.file=path.join(root,'rig-optimization-memory.json')}
  async initialize(){const raw=await readRecoverableJson(this.file);this.data=normalizeOptimizationMemory(raw);if(raw&&JSON.stringify(raw)!==JSON.stringify(this.data))await this.persist();return this.snapshot()}
  snapshot(){return structuredClone(this.data)}
  matchingRegression(config:LabRun['config'],actionId:string,now=Date.now()):OptimizationMemoryRecord|undefined{
    const fingerprint=JSON.stringify(performanceFingerprint(config))
    return this.data.records.find(record=>record.profileId===config.profileId&&record.action.id===actionId&&record.objective===(config.objective??config.target??'unknown')&&
      record.classification==='performance regression'&&record.comparisonEligible&&record.lastValidatedAt!=null&&now-record.lastValidatedAt<=30*86400000&&JSON.stringify(record.fingerprint)===fingerprint)
  }
  invalidateHardwareChanges(system:{cpuModel?:string|null;memoryTotalBytes?:number|null;hardwareDetails?:{gpus?:{name:string;driver?:string|null;vendorId?:string|null;deviceId?:string|null;dedicatedMemoryBytes?:number|null;classification?:string}[];memoryModules?:{capacityBytes?:number|null;type?:string|null;configuredSpeedMHz?:number|null}[];os?:{caption?:string|null;build?:string|null}}|null;displays?:{id:string;label?:string;width:number;height:number;refreshRate:number}[]},now=Date.now()){
    const current={cpu:system.cpuModel??null,ram:system.memoryTotalBytes??null,
      gpus:system.hardwareDetails?.gpus?.map(g=>({name:g.name,driver:g.driver??null,vendorId:g.vendorId??null,deviceId:g.deviceId??null,dedicatedMemoryBytes:g.dedicatedMemoryBytes??null,classification:g.classification}))??null,
      modules:system.hardwareDetails?.memoryModules?.map(m=>({capacityBytes:m.capacityBytes??null,type:m.type??null,configuredSpeedMHz:m.configuredSpeedMHz??null}))??null,
      windowsVersion:system.hardwareDetails?.os?.caption??null,windowsBuild:system.hardwareDetails?.os?.build??null,
      displays:system.displays?.map(d=>({id:d.id,label:d.label??'',width:d.width,height:d.height,refreshRate:d.refreshRate})).sort((a,b)=>a.id.localeCompare(b.id))??null}
    let changed=false
    const records=this.data.records.map(record=>{
      const fp=record.fingerprint as Record<string,unknown>,cpu=fp.cpu as Record<string,unknown>|undefined,ram=fp.ram as Record<string,unknown>|undefined,windows=fp.windows as Record<string,unknown>|undefined
      const knownDiff=(old:unknown,value:unknown):boolean=>{
        if(old==null||value==null)return false
        if(Array.isArray(old)&&Array.isArray(value)){
          if(old.length!==value.length)return true
          const key=(item:unknown)=>item&&typeof item==='object'?String((item as Record<string,unknown>).name??(item as Record<string,unknown>).id??JSON.stringify(item)):String(item)
          const left=[...old].sort((a,b)=>key(a).localeCompare(key(b))),right=[...value].sort((a,b)=>key(a).localeCompare(key(b)))
          return left.some((item,index)=>knownDiff(item,right[index]))
        }
        if(old&&typeof old==='object'&&value&&typeof value==='object'){
          const left=old as Record<string,unknown>,right=value as Record<string,unknown>
          return Object.keys(left).some(key=>left[key]!=null&&right[key]!=null&&knownDiff(left[key],right[key]))
        }
        return old!==value
      }
      const stale=knownDiff(cpu?.model,current.cpu)||knownDiff(ram?.capacityBytes,current.ram)||knownDiff(fp.gpus,current.gpus)||knownDiff(ram?.modules,current.modules)||
        knownDiff(windows?.version,current.windowsVersion)||knownDiff(windows?.build,current.windowsBuild)||knownDiff(fp.displays,current.displays)
      if(!stale||record.classification==='requires revalidation')return record
      changed=true
      return {...record,priorClassification:record.classification,classification:'requires revalidation' as const,comparisonEligible:false,
        eligibilityReasons:[...new Set([...record.eligibilityReasons,'Detected hardware or display configuration changed since this evidence was recorded.'])]}
    })
    if(changed){this.data={...this.data,records,updatedAt:now};return this.persist().then(()=>this.snapshot())}
    return Promise.resolve(this.snapshot())
  }
  async invalidateEnvironmentChanges(current:{powerPlanGuid?:string|null;powerSource?:string|null;windowsSettings?:unknown;windowsSettingsByProfile?:Record<string,unknown>},now=Date.now()){
    const next=invalidateOptimizationMemoryEnvironment(this.data,current,now)
    if(next!==this.data){this.data=next;await this.persist()}
    return this.snapshot()
  }
  async invalidateExecutableChanges(current:Record<string,string|null>,now=Date.now()){
    const next=invalidateOptimizationMemoryExecutables(this.data,current,now)
    if(next!==this.data){this.data=next;await this.persist()}
    return this.snapshot()
  }
  async ingest(runs:LabRun[],anchor:LabRun,now=Date.now()){
    const record=createOptimizationMemoryRecord(runs,anchor,now)
    if(!record)return this.snapshot()
    const next=upsertOptimizationMemory(this.data,record)
    if(JSON.stringify(next)!==JSON.stringify(this.data)){this.data=next;await this.persist()}
    return this.snapshot()
  }
  async remove(id:string){if(typeof id!=='string'||!/^memory-[a-f0-9]{16}$/.test(id))throw new TypeError('Invalid optimization memory record ID.');this.data=deleteOptimizationMemoryRecord(this.data,id);await this.persist();return this.snapshot()}
  async clear(){this.data=emptyOptimizationMemory();await this.persist();return this.snapshot()}
  private persist(){const operation=this.queue.then(()=>writeRecoverableJson(this.file,this.data));this.queue=operation.catch(()=>undefined);return operation}
}
