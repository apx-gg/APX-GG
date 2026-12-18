// One bounded server pass. No scheduler or credentials in the desktop app.
import {createClient} from '@supabase/supabase-js'
import {pathToFileURL} from 'node:url'
import {readFile,stat} from 'node:fs/promises'
import {retrieve} from './provider.mjs'
import {processPatch} from './processor.mjs'
import {version} from './patch.mjs'
import {validate} from '../../src/intel/meta.ts'
import {checkEntry} from '../../src/intel/competitive.ts'

export function classify(error){
 const m=error?.message
 if(m==='HTTP 429')return 'rate limited'
 if(['HTTP 401','HTTP 403','Unapproved source'].includes(m))return 'authorization'
 if(m==='missing export')return m
 if(m==='database')return m
 if(error instanceof SyntaxError||/schema|Invalid|Unsupported|Unexpected|Malformed/i.test(m))return 'schema'
 if(error instanceof TypeError||/HTTP |timeout|abort|fetch/i.test(m))return 'transport'
 return 'extraction'
}
async function loadExport(s,manifest){
 const path=Object.hasOwn(manifest,s.id)&&manifest[s.id]
 if(typeof path!=='string')throw Error('missing export')
 const info=await stat(path)
 if(!info.isFile()||info.size>1000000)throw Error('Invalid size')
 return JSON.parse(await readFile(path,'utf8'))
}
export async function runOnce(rpc,{request=fetch,manifest={},read=loadExport}={}){
 const job=await rpc('ops_claim',{rule_version:version})
 if(!job)return 'idle'
 const {jid,token,kind,source:s}=job
 const lease={jid,token}
 const signal=AbortSignal.timeout(45000)
 let transfer=null
 try{
  let result={}
  if(kind==='feed'){
   result=await retrieve(s,async(url,options)=>{
    const response=await request(url,{...options,signal:AbortSignal.any([signal,options.signal])})
    const len=response.headers.get('content-length')
    if(len&&/^\d{1,10}$/.test(len))transfer=Number(len)
    return response
   },true)
  }else if(kind==='patch'){
   if(s.live||!s.authority)throw Error('Unapproved source')
   const steps=[]
   await processPatch(s,async(state,data)=>{steps.push({state,data})})
   result={lease:s.lease,steps}
  }else if(kind==='meta'||kind==='competition'){
   const file=await read(s,manifest)
   if(kind==='meta'){
    const url=new URL(file.url)
    if(url.origin!==new URL(s.url).origin||url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Unapproved source')
    result={url:url.href,data:validate(s.game,file.data),replaces:file.replaces??null}
   }else{
    if(!Array.isArray(file)||!file.length||file.length>100||s.id==='od')throw Error('Invalid export')
    result=file.map(d=>checkEntry(d,s))
   }
  }else if(kind!=='maintenance')throw Error('Unapproved source')
  signal.throwIfAborted()
  await rpc('ops_complete',{...lease,result,transfer})
  return 'finished'
 }catch(error){
  const code=classify(error)
  await rpc('ops_fail',{...lease,code,delay_seconds:Math.min(31536000,Math.max(0,Math.ceil(error.delay||0)))})
  return code
 }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:key,INTEL_EXPORT_MAP}=process.env
 if(process.env.INTEL_INGESTION!=='enabled'||process.env.INTEL_SCHEDULING!=='enabled')throw Error('Dispatch locked')
 if(!url?.startsWith('https://')||!key||process.argv[2]!=='--once')throw Error('Explicit trusted server configuration required')
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{fetch:(url,init)=>fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(12000)})}})
 const rpc=async(name,args)=>{const {data,error}=await db.rpc(name,args);if(error)throw Error('database');return data}
 try{console.log(await runOnce(rpc,{manifest:JSON.parse(INTEL_EXPORT_MAP||'{}')}))}
 catch{console.error('Dispatch interrupted. Inspect lease and database health.');process.exitCode=1}
}
