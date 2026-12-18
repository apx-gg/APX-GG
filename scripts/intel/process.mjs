import {createClient} from '@supabase/supabase-js'
import {processPatch,gateway,estimate} from './processor.mjs'
import {version} from './patch.mjs'

const env=process.env
const config=JSON.parse(env.INTEL_PATCH_GATEWAYS||'{}')
if(process.argv.includes('--estimate')){
 const costs=['generating','verifying'].map(s=>estimate(config[s]))
 console.log({maximumUsdPerAttempt:costs[0]+costs[1],stageUsd:costs})
}else{
 if(env.INTEL_INGESTION!=='enabled')throw Error('Processing locked')
 if(!env.SUPABASE_URL?.startsWith('https://')||!env.SUPABASE_SERVICE_ROLE_KEY)throw Error('Missing server configuration')
 const db=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:(url,init)=>fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(8000)})}
 })
 async function rpc(name,args){
  const {data,error}=await db.rpc('intel_patch_'+name,args)
  if(error)throw Error('Patch RPC failed: '+name)
  return data
 }
 const job=await rpc('trusted_claim',{rule_version:version})
 if(job){
  if(!job.authority)throw Error('Official authority required')
  const identity={jid:job.id,token:job.lease}
  const step=(next_state,payload)=>rpc('step',{...identity,next_state,payload})
  let provider
  if(job.live){
   try{
    provider=gateway({...config,authorized:env.INTEL_PATCH_LIVE==='authorized'},
     args=>rpc('reserve',{...identity,...args}),async(id,actual_tokens)=>{
      const {error}=await db.from('intel_patch_usage').update({actual_tokens}).eq('id',id)
      if(error)throw Error('Usage recording failed')
     })
   }catch{await step('requires_review',{reason:'Live configuration unavailable'});process.exitCode=1}
  }
  if(!process.exitCode)await processPatch(job,step,provider)
 }
}
