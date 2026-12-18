// Run on a trusted scheduler only. No browser imports.
import {createClient} from '@supabase/supabase-js'
import {runBatch} from './provider.mjs'
const {SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY}=process.env
if(process.env.INTEL_INGESTION!=='enabled')throw Error('Ingestion locked')
if(!SUPABASE_URL?.startsWith('https://')||!SUPABASE_SERVICE_ROLE_KEY) throw Error('Missing server configuration')
const db=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{
 auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{fetch:(url,init)=>fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(8000)})}
})
const {data,error}=await db.rpc('intel_claim')
if(error)throw Error('Intel lease unavailable')
const evidence=process.env.INTEL_PATCH_EVIDENCE==='enabled'
const failures=await runBatch(data,async ({job},result)=>{
 const {error}=await db.rpc('intel_integrity_finish',{job,result,evidence})
 if(error)throw Error('Could not finalize source')
},fetch,evidence)
console.log({claimed:data.length,failed:failures})
if(failures.length)process.exitCode=1
