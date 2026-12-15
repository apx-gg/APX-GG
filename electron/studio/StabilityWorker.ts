import {Worker} from 'node:worker_threads'
import {shellProbe} from './CenterNative.ts'
import {incident,type Incident} from '../../src/rig/stability.ts'

// The worker never loops autonomously. Each permit buys one bounded slice.
// Shared by the isolated worker and fault-injection fixtures. No IPC fault switch.
export function memorySlice(a:Uint32Array,cursor:number,passes:number,checking:boolean){
 const end=Math.min(cursor+32768,a.length)
 for(;cursor<end;cursor++){
  const expect=[0xaaaaaaaa,0x55555555,cursor,~cursor][passes%4]!>>>0
  if(checking){
   if(a[cursor]!==expect)throw Error('Memory pattern mismatch')
  }else a[cursor]=expect
 }
 return end
}
const code=`
const {parentPort,workerData:d}=require('node:worker_threads')
let cursor=0,passes=0,checking=false
const a=new Uint32Array(d.bytes/4)
const slice=(${memorySlice.toString()})
const ttl=setTimeout(()=>process.exit(0),d.ms)
parentPort.on('message',()=>{
 if(d.cpu){
  const start=performance.now()
  do{
   let sum=0
   for(let i=1;i<=1024;i++)sum+=i
   if(sum!==524800)throw Error('CPU calculation mismatch')
   passes++
  }while(performance.now()-start<d.intensity)
 }else{
  cursor=slice(a,cursor,passes,checking)
  if(cursor===a.length){
   if(checking)passes++
   cursor=0;checking=!checking
  }
 }
 parentPort.postMessage(passes)
})
`
export class SliceWorker{
 private worker?:Worker
 private sent=0
 private closed=false
 private termination?:Promise<number>
 private end=0
 passes=0
 error?:string
 constructor(cpu:boolean,intensity:number,threadsMs:number){
  if(!Number.isInteger(intensity)||intensity<1||intensity>3||!Number.isInteger(threadsMs)||threadsMs<1||threadsMs>300000)throw Error('Invalid worker limits')
  this.end=performance.now()+threadsMs
  const w=this.worker=new Worker(code,{eval:true,workerData:{cpu,intensity,ms:threadsMs,bytes:cpu?0:2**(19+intensity)},resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8}})
  w.on('message',(n:number)=>{if(Number.isSafeInteger(n)&&n>=this.passes){this.passes=n;this.sent=0}else this.error='Invalid worker response'})
  w.on('error',e=>{this.error=e instanceof Error&&e.message.includes('mismatch')?'Workload calculation mismatch':'Worker failure'})
  w.once('exit',code=>{if(!this.closed&&(code!==0||performance.now()<this.end-100))this.error??='Unexpected worker exit'})
 }
 tick(){
  const now=performance.now()
  if(this.sent&&now-this.sent>1500)this.error='Worker heartbeat timeout'
  if(!this.error&&!this.sent&&now<this.end&&!this.closed){this.sent=now;this.worker?.postMessage(1)}
 }
 async stop(){
  this.closed=true
  const w=this.worker;this.worker=undefined
  if(w)this.termination=w.terminate()
  await this.termination
 }
}
// Development harness only. Physical CPU and combined modes have no authorization path.
export function cpuGroup(threads:number,intensity:number,ms:number){
 if(![1,2].includes(threads))throw Error('Invalid concurrency')
 const workers:SliceWorker[]=[]
 try{
  for(let i=0;i<threads;i++)workers.push(new SliceWorker(true,intensity,ms))
 }catch(e){for(const w of workers)void w.stop();throw e}
 return {
  tick(){if(!workers.some(w=>w.error))for(const w of workers)w.tick()},
  get error(){return workers.find(w=>w.error)?.error},
  get passes(){return Math.min(...workers.map(w=>w.passes))},
  stop(){return Promise.all(workers.map(w=>w.stop()))}
 }
}
export async function windowsEvents(from:number,to:number):Promise<Incident[]>{
 const records=await shellProbe<{provider:string;id:number;at:number}[]>(`
$start=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$arg.from).LocalDateTime
$end=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$arg.to).LocalDateTime
$rows=@(foreach($log in 'System','Application'){
 try{
  $items=Get-WinEvent -FilterHashtable @{LogName=$log;StartTime=$start;EndTime=$end} -MaxEvents 513 -ErrorAction Stop
  if(@($items).Count -gt 512){throw 'Incomplete event window'}
  foreach($item in $items){
   if($item.ProviderName -in 'Microsoft-Windows-WHEA-Logger','Display','Application Error','Microsoft-Windows-Kernel-Power','EventLog'){
    @{provider=$item.ProviderName;id=$item.Id;at=([DateTimeOffset]$item.TimeCreated).ToUnixTimeMilliseconds()}
   }
  }
 }catch{if($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*'){throw}}
})
ConvertTo-Json -InputObject $rows -Compress
`,{from,to},5000,false)
 return records.flatMap(r=>{const e=incident(r.provider,r.id,r.at);return e&&r.at>=from&&r.at<=to?[e]:[]})
}

