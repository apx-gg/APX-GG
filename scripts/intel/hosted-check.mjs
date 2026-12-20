// Read-only. Use only the desktop publishable configuration. Never prints row data.
import {localMeta} from './meta-local.mjs'
const {VITE_SUPABASE_URL:base,VITE_SUPABASE_PUBLISHABLE_KEY:apikey}=process.env
if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base)||!apikey)throw Error('Desktop configuration required')
const {db}=await localMeta(undefined,true)
try{
 const {rows}=await db.query("select tablename as name,rowsecurity from pg_tables where schemaname='public' order by 1")
 for(const q of ['auth/v1/settings',...rows.map(r=>'rest/v1/'+r.name+'?select=*&limit=0'),'rest/v1/profile_games?select=game_id&limit=0','rest/v1/apx_onboarding_state?select=answers&limit=0','rest/v1/rpc/intel_cache_ttl','functions/v1/ask-intel']){
  const r=await fetch(base+'/'+q,{headers:{apikey},method:q.startsWith('functions')?'OPTIONS':'GET',redirect:'error',signal:AbortSignal.timeout(10000)})
  const code=r.ok?'':(await r.json().catch(()=>({}))).code
  console.log(q.split('?')[0],r.status,/^(PGRST\d{3}|[A-Z0-9]{5})$/.test(code)?code:'')
  await r.body?.cancel().catch(()=>{})
 }
 console.log('local tables',rows.length,'RLS',rows.filter(r=>r.rowsecurity).length)
 for(const table of ['pg_policies','pg_indexes'])console.log(table,(await db.query("select count(*) from "+table+" where schemaname='public'")).rows[0].count)
}finally{await db.close()}
