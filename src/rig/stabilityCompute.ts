// One outstanding dispatch. Caller supplies a dedicated worker only after desktop authorization.
// No production adapter is authorized in SL-002.
export function verifyWords(words:Uint32Array,count:number,seed:number){
 if(words.length!==count)return false
 for(let i=0;i<count;i++)if(words[i]!==((Math.imul(i^seed,1664525)+1013904223)>>>0))return false
 return true
}

// W3C WebGPU buffer usage and read mapping flags.
const GPUBufferUsage={STORAGE:0x80,COPY_SRC:4,COPY_DST:8,MAP_READ:1}
const GPUMapMode={READ:1}
export async function gpuSlice(device:GPUDevice,intensity:number,seed:number){
 if(![1,2,3].includes(intensity)||!Number.isInteger(seed)||seed<0||seed>65535)throw Error('Invalid GPU permit')
 const count=64*(1<<(intensity-1)),size=count*4
 const storage=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})
 let read:GPUBuffer|undefined
 try{
  read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
  const module=device.createShaderModule({code:`
   @group(0) @binding(0) var<storage,read_write> outData:array<u32>;
   @compute @workgroup_size(64)
   fn main(@builtin(global_invocation_id) id:vec3<u32>) {
    outData[id.x]=(id.x ^ ${seed}u)*1664525u+1013904223u;
   }`})
  const pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'main'}})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:storage}}]})
  const cmd=device.createCommandEncoder()
  const pass=cmd.beginComputePass()
  pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(count/64);pass.end()
  cmd.copyBufferToBuffer(storage,0,read,0,size)
  device.queue.submit([cmd.finish()])
  await read.mapAsync(GPUMapMode.READ)
  if(!verifyWords(new Uint32Array(read.getMappedRange()),count,seed))throw Error('GPU calculation mismatch')
  read.unmap()
 }finally{read?.destroy();storage.destroy()}
}

export type ComputeWorker={passes:number;error?:string;tick:()=>void;stop:()=>Promise<unknown>}
export type Envelope={at:number;temperature:number;limit:number;power:number;watts:number;throttled:boolean}
export function computeFault(e:Envelope|undefined,now:number){
 if(!e||![now,e.at,e.temperature,e.limit,e.power,e.watts].every(Number.isFinite)||
    e.at<=0||now<e.at||now-e.at>4000||e.limit<=0||e.watts<=0||e.power<0||e.throttled!==false)
  return 'Missing, stale or throttled package telemetry'
 if(e.temperature>=e.limit||e.power>=e.watts)return 'Device operating limit reached'
}

// Shared supervisory contract for bounded development controls. No renderer IPC.
export class ComputeSession{
 private worker:ComputeWorker
 private end:number
 private cooldown:number
 private stopping?:Promise<unknown>
 phase:'Running'|'Stopping'|'Cooldown'|'Completed'|'Stopped'='Running'
 failure?:string
 constructor(worker:ComputeWorker,now:number,ms:number,cooldown:number){
  if(![now,ms,cooldown].every(Number.isSafeInteger)||ms<1||ms>300000||cooldown<3000||cooldown>60000)throw Error('Invalid timing')
  this.worker=worker;this.end=now+ms;this.cooldown=cooldown
 }
 async tick(now:number,sensor?:Envelope,conflict?:string){
  if(this.phase==='Completed'||this.phase==='Stopped')return
  const fault=conflict||this.worker.error||computeFault(sensor,now)
  if(fault)return this.cancel(fault)
  if(this.phase==='Stopping')return
  if(this.phase==='Running'&&now<this.end){
   try{this.worker.tick()}catch{return this.cancel('Worker failure')}
   if(this.worker.error)await this.cancel(this.worker.error)
   return
  }
  if(this.phase==='Running'){
   this.phase='Stopping'
   try{await this.release()}catch{return this.cancel('Cleanup failure')}
   if(this.failure)return
   if(this.worker.error||!this.worker.passes)return this.cancel(this.worker.error||'No verified calculations')
   this.phase='Cooldown';this.end=now+this.cooldown
  }else if(now>=this.end)this.phase='Completed'
 }
 private release(){return this.stopping??=Promise.resolve().then(()=>this.worker.stop())}
 async cancel(reason='Cancelled'){
  this.failure??=reason;this.phase='Stopped'
  try{await this.release()}catch{this.failure='Cleanup failure'}
 }
}

