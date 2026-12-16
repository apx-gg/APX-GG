import {readFile,stat} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {createClient} from '@supabase/supabase-js'
import {checkEntry} from '../../src/intel/competitive.ts'

export async function matches(s,request=fetch){
 if(s.id!=='od'||s.url!=='https://api.opendota.com/api/proMatches')throw Error('Unsupported feed')
 const res=await request(s.url,{redirect:'error',signal:AbortSignal.timeout(12000)})
 const reader=res.body?.getReader()
 try{
  if(!reader||!res.ok||!res.headers.get('content-type')?.startsWith('application/json'))throw Error('Feed unavailable')
  const parts=[]
  let bytes=0
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   if((bytes+=value.length)>1500000)throw Error('Feed limit')
   parts.push(value)
  }
  const rows=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(parts)))
  if(!Array.isArray(rows))throw Error('Invalid response')
  return rows.slice(0,100).flatMap(m=>{
   if(![m.match_id,m.start_time,m.duration,m.radiant_team_id,m.dire_team_id,m.leagueid].every(x=>Number.isSafeInteger(x)&&x>0)||typeof m.radiant_win!=='boolean'||!m.radiant_name||!m.dire_name||!m.league_name)return []
   const name=m.radiant_name+' vs '+m.dire_name,start=new Date(m.start_time*1000).toISOString().replace('.000Z','Z')
   const tournament=m.league_name.trim(),result=m.radiant_win?m.radiant_name:m.dire_name
   const refs=['team:od_'+m.radiant_team_id,'team:od_'+m.dire_team_id,'league:od_'+m.leagueid]
   const proof={kind:'Match '+m.match_id,name,status:'Completed game · duration '+m.duration+'s',start:m.start_time+' UTC = '+start,
    tournament,result:'radiant_win '+m.radiant_win+' · game winner '+result,[refs[0]]:m.radiant_name,[refs[1]]:m.dire_name,[refs[2]]:tournament}
   return [checkEntry({key:'match:od_'+m.match_id,kind:'Match',name,status:'Completed',start,result,tournament,refs,published:null,url:s.url,proof},s)]
  })
 }finally{await reader?.cancel().catch(()=>{});reader?.releaseLock()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [src,path]=process.argv.slice(2)
 let local,db
 try{
  if(src==='--probe'){
   const {localMeta}=await import('./meta-local.mjs')
   local=await localMeta()
   await local.exec("set role authenticated;select comp_review('od',null,'enable','Disposable staging only',24);set role service_role")
   const s=await local.one("select to_jsonb(s) from comp_sources s where id='od'")
   const token=await local.one("select comp_claim('od')::text")
   const rows=await matches(s)
   console.log('Pending',await local.one("select comp_stage('od',$1,$2)",[token,JSON.stringify(rows)]))
  }else{
   const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:secret}=process.env
   if(!url?.startsWith('https://')||!secret||!path||src==='od')throw Error('Authorized export required')
   db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}})
   const {data:s}=await db.from('comp_sources').select('*').eq('id',src).eq('enabled',true).single()
   if(!s)throw Error('Unavailable')
   const {data:token}=await db.rpc('comp_claim',{src})
   if(!token)throw Error('Not due')
   try{
    const info=await stat(path)
    if(!info.isFile()||info.size>1000000)throw Error()
    const items=JSON.parse(await readFile(path,'utf8')).map(d=>checkEntry(d,s))
    const result=await db.rpc('comp_stage',{src,token,items})
    if(result.error)throw Error()
    console.log('Staged',result.data)
   }catch{
    await db.rpc('comp_stage',{src,token,items:null})
    throw Error('Import rejected')
   }
  }
 }finally{await local?.db.close()}
}
