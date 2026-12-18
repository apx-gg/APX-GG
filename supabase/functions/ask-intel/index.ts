import {answer,frames,type Plan,type Pool,type RequestData} from './engine.ts'
import type {Game} from '../../../src/intel/feed.ts'
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'}
const base=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!
const fail=(status:number)=>new Response(null,{status,headers})
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response(null,{headers})
 if(req.method!=='POST')return fail(405)
 const auth=req.headers.get('authorization')
 if(!auth?.startsWith('Bearer '))return fail(401)
 const controller=new AbortController()
 const signal=AbortSignal.any([controller.signal,req.signal,AbortSignal.timeout(25000)])
 async function api<T>(path:string,body?:unknown,service=false,final=false):Promise<T>{
  const r=await fetch(base+path,{method:body?'POST':'GET',redirect:'error',signal:final?AbortSignal.timeout(4000):signal,
   headers:{apikey:service?key:anon,Authorization:service?'Bearer '+key:auth!,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
  if(!r.ok){await r.body?.cancel();throw Error('Unavailable')}
  return (r.status===204?null:await r.json()) as T
 }
 const rpc='/rest/v1/rpc/ask_'
 let ticket='',outcome='retrieval',units=0,inputUnits=0,ended=false
 async function finish(status:string){
  if(!ticket||ended)return
  ended=true
  await api('/rest/v1/rpc/ops_finish',{ticket,outcome:status,units,input_units:inputUnits},true,true).catch(()=>{})
 }
 try{
  const user=await api<{id:string}>('/auth/v1/user').catch(()=>null)
  if(!user?.id)return fail(401)
  if(Deno.env.get('INTEL_ASK')!=='enabled')return fail(503)
  const reader=req.body?.getReader()
  if(!reader)return fail(400)
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let raw=''
  try{
   for(;;){
    const {value,done}=await reader.read()
    if(done)break
    raw+=decoder.decode(value,{stream:true})
    if(raw.length>12000)return fail(413)
   }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const input:RequestData=JSON.parse(raw+decoder.decode())
  if(typeof input.question!=='string'||!input.question.trim()||input.question.length>1000||!['Quick','Detailed','Research'].includes(input.mode)||
    typeof input.game!=='string'||!/^[a-z0-9_-]{1,60}$/.test(input.game)||input.focus!==undefined&&!/^[a-z0-9:_-]{1,100}$/.test(input.focus)||
    input.previous!==undefined&&(!Array.isArray(input.previous)||input.previous.some(x=>typeof x!=='string'||x.length>1000)))return fail(400)
  const rid=(input as RequestData&{rid?:string}).rid??crypto.randomUUID()
  if(typeof rid!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(rid))return fail(400)
  const plan=await api<Plan&{ticket:string}>('/rest/v1/rpc/ops_ask',{actor:user.id,requested:input.mode,rid},true).catch(()=>null)
  if(!plan)return fail(429)
  ticket=plan.ticket
  // Compress only earlier questions. Current evidence is retrieved and cited again.
  input.previous=plan.context_size?[...new Set(input.previous?.slice(-plan.context_size).map(q=>q.replace(/\s+/g,' ').trim().slice(0,360)))]:[]
  inputUnits=Math.ceil(new TextEncoder().encode(JSON.stringify([input.question,input.previous])).length/3)
  const [games,pool]=await Promise.all([api<Game[]>('/rest/v1/intel_games?select=id,title,aliases&limit=100'),
   api<Pool>(rpc+'pool',{g:input.game,n:plan.items,focus:input.focus??''})])
  outcome='provider'
  const result=await answer(input,plan,games,pool,signal)
  const estimate=()=>Math.ceil(new TextEncoder().encode(JSON.stringify([input.question,input.previous,result])).length/3)
  while(result.facts.length&&estimate()>plan.cap)result.facts.pop()
  if(estimate()>plan.cap||result.status==='ok'&&!result.facts.length){await finish('budget');return fail(429)}
  units=estimate()
  const enabled=await api<{enabled:boolean}[]>('/rest/v1/ask_config?select=enabled',undefined,true)
  if(!enabled[0]?.enabled){await finish('shutdown');return fail(503)}
  const stream=frames(result,signal),encoder=new TextEncoder()
  return new Response(new ReadableStream({
   async pull(c){
    try{
     const step=await stream.next()
     if(step.done){await finish(result.status);c.close()}
     else c.enqueue(encoder.encode(step.value))
    }catch{await finish('cancelled');c.error(Error('Stopped'))}
   },
   async cancel(){controller.abort();await stream.return(undefined);await finish('cancelled')}
  }),{headers:{...headers,'Content-Type':'application/x-ndjson'}})
 }catch{
  await finish(signal.aborted?'cancelled':outcome)
  return fail(signal.aborted?408:503)
 }
})
