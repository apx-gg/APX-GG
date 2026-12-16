import type {Answer} from '../../supabase/functions/ask-intel/engine.ts'
export type Turn={question:string;mode:string;answer:Answer}
export async function readAnswer(body:ReadableStream<Uint8Array>,signal:AbortSignal,update:(a:Answer)=>void){
 const reader=body.getReader(),decoder=new TextDecoder()
 let buffer='',result:Answer|undefined,total=0
 const abort=()=>{void reader.cancel().catch(()=>{})}
 signal.addEventListener('abort',abort,{once:true})
 try{
  while(true){
   signal.throwIfAborted()
   const {done,value}=await reader.read()
   signal.throwIfAborted()
   if(done)throw Error('Incomplete response')
   if((total+=value.length)>128000)throw Error('Response limit')
   buffer+=decoder.decode(value,{stream:true})
   const lines=buffer.split('\n')
   buffer=lines.pop()!
   for(const line of lines){
    const data=JSON.parse(line)
    if(!result&&typeof data.summary==='string'&&Array.isArray(data.notes))result={...data,facts:[]} as Answer
    else if(data.fact&&result&&result.facts.length<8)result={...result,facts:[...result.facts,data.fact]}
    else if(data.done&&result)return result
    else throw Error('Invalid response')
    update(result)
   }
  }
 }finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock()}
}
