import {gpuSlice} from './stabilityCompute.ts'

// Dedicated-worker entry point for future validated hosts. No automatic device request.
let device:GPUDevice|undefined,busy=false,closed=false,sequence=0,last=-Infinity
function stop(reason:string){
 if(closed)return
 closed=true;device?.destroy();self.postMessage({reason});self.close()
}
self.onmessage=async({data})=>{
 if(closed)return
 if(data?.kind==='stop')return stop('Cancelled')
 const now=performance.now()
 if(now-last<100||busy||data?.kind!=='permit'||![1,2,3].includes(data.intensity)||sequence>=150)return stop('Invalid permit')
 last=now;busy=true
 const timer=setTimeout(()=>stop('GPU timeout'),1500)
 try{
  if(!device){
   const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
   if(!adapter||adapter.info.isFallbackAdapter||!adapter.info.vendor||adapter.info.vendor!==data.vendor)return stop('Adapter unavailable')
   if(closed)return
   device=await adapter.requestDevice()
   if(closed){device.destroy();return}
   device.lost.then(()=>stop('GPU device lost'))
   device.onuncapturederror=()=>stop('GPU error')
   setTimeout(()=>stop('Deadline'),15000)
  }
  await gpuSlice(device,data.intensity,sequence++)
  if(!closed)self.postMessage({passes:sequence})
 }catch(e){stop(e instanceof Error&&e.message.includes('mismatch')?'GPU calculation mismatch':'GPU unavailable')}
 finally{clearTimeout(timer);busy=false}
}

