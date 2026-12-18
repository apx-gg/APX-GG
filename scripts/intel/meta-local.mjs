// Disposable local integration database only. Never reads server credentials.
import {PGlite} from '@electric-sql/pglite'
import {readFileSync,readdirSync} from 'node:fs'
import {dotaURL,fetchHeroes} from './meta-provider.mjs'
export async function localMeta(beforeOperations,registryOnly=false){
 const db=new PGlite()
 const exec=s=>db.exec(s)
 const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]??{})[0]
 await exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
 create function public.is_apx_feedback_admin() returns boolean language sql as $$select current_setting('app.staff')='yes'$$;
 set app.staff='yes';set app.uid='00000000-0000-0000-0000-000000000001';insert into auth.users values(auth.uid()),('00000000-0000-0000-0000-000000000002');`)
 for(const file of readdirSync('supabase/migrations').filter(s=>/^2027(01(2[3-9]|3[01])|0201).*intel.*sql$/.test(s)).sort()){
  if(file.startsWith('20270201'))await beforeOperations?.({db,exec,one})
  await exec(readFileSync('supabase/migrations/'+file,'utf8'))
 }
 if(registryOnly)return {db,exec,one}
 await exec("set role authenticated;select meta_review('opendota',null,'enable','Disposable local validation');set role service_role")
 const stage=async(data,previous=null,url=dotaURL)=>{
  const lease=await one("select meta_claim('opendota')")
  return one("select meta_stage('opendota',$1,$2,$3,$4)",[lease,url,data,previous])
 }
 return {db,exec,one,stage}
}
if(process.argv.includes('--live')){
 const {db,one,stage}=await localMeta()
 try{
  const data=await fetchHeroes()
  const id=await stage(data)
  console.log({staged:!!id,records:await one("select jsonb_array_length(data->'points') from meta_batches"),heroes:data.points.length/3,missing:data.points.filter(p=>p.value===null).length,period:data.start,version:data.version,status:await one('select state from meta_batches')})
 }finally{await db.close()}
}
