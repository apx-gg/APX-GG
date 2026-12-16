// Trusted, one-shot server import. Files are authorized operator exports only.
import {readFile,stat} from 'node:fs/promises'
import {createClient} from '@supabase/supabase-js'
import {fetchHeroes,dotaURL} from './meta-provider.mjs'
import {validate} from '../../src/intel/meta.ts'
const {SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY}=process.env
if(!SUPABASE_URL?.startsWith('https://')||!SUPABASE_SERVICE_ROLE_KEY)throw Error('Server configuration missing')
const db=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{fetch:(url,options)=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)})}})
const [src,file]=process.argv.slice(2)
const {data:s,error}=await db.from('meta_sources').select('*').eq('id',src).eq('enabled',true).single()
if(error||!s||(!file&&(s.id!=='opendota'||s.url!==dotaURL)))throw Error('Disabled or unsupported source')
const {data:token,error:failure}=await db.rpc('meta_claim',{src})
if(failure||!token)throw Error('Source busy or not due')
try{
 let input
 if(file){
  const info=await stat(file)
  if(!info.isFile()||info.size>1000000)throw Error()
  input=JSON.parse(await readFile(file,'utf8'))
 }else input={url:dotaURL,data:await fetchHeroes()}
 const url=new URL(input.url)
 if(url.origin!==new URL(s.url).origin||url.username||url.password||url.search||url.hash)throw Error()
 const payload=validate(s.game,input.data)
 const reply=await db.rpc('meta_stage',{src,token,link:url.href,payload,previous:input.replaces??null})
 if(reply.error)throw Error()
 console.log(reply.data?'Staged for staff review':'Unchanged snapshot')
}catch{
 await db.rpc('meta_stage',{src,token,link:null,payload:null,previous:null})
 throw Error('Statistical import failed')
}
