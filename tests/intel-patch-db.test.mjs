import test from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import {processPatch} from '../scripts/intel/processor.mjs'

test('Patch DB leases, role isolation, budget reservation, correction and revision retirement',async t=>{
 const db=new PGlite()
 t.after(()=>db.close())
 const exec=s=>db.exec(s)
 const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]??{})[0]
 await exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
 create function public.is_apx_feedback_admin() returns boolean language sql as $$select current_setting('app.staff')='yes'$$;
 set app.staff='no';`)
 for(const path of ['20270123000000_apx_intel','20270124000000_intel_patch'])await exec(readFileSync('supabase/migrations/'+path+'.sql','utf8'))
 await exec("set role authenticated")
 await assert.rejects(exec("select intel_patch_claim('patch-1.rules-1')"),/permission denied/)
 await assert.rejects(exec("select intel_patch_admin(null,'stop','')"),/privilege/i)
 await exec("set app.staff='yes';select intel_configure('cs2-steam',true,true,60,true);set role service_role")
 const claim=()=>one("select intel_patch_claim('patch-1.rules-1')")
 assert.equal(await claim(),null)
 await exec("update intel_patch_policy set enabled=true,since_at=now()-interval '1 day'")
 async function ingest(digest){
  await exec('update intel_sources set attempted=null,due=now() where enabled')
  const job=await one('select intel_claim()')
  await one('select intel_patch_ingest($1,$2)',[job.job,{items:[{gid:'13',title:'Patch',digest,categories:['Patch notes'],published:new Date().toISOString(),url:'https://store.steampowered.com/news/externalpost/steam_community_announcements/13',evidence:'Movement speed increased from 1 to 2'}]}])
 }
 await ingest('a')
 const j=await claim()
 assert.ok(j)
 assert.equal(await claim(),null)
 const step=(state,payload)=>one('select intel_patch_step($1,$2,$3,$4)',[j.id,j.lease,state,payload])
 const reserve=()=>one("select intel_patch_reserve($1,$2,'mock','test','generating',0.1,100)",[j.id,j.lease])
 await processPatch(j,async(state,payload)=>{
  await step(state,payload)
  if(state==='generating'){
   await exec('update intel_patch_policy set live=true,day_requests=2,day_tokens=200,month_usd=0.1,day_usd=1')
   await reserve()
   await assert.rejects(reserve(),/Budget/)
   await exec('update intel_patch_policy set live=false')
  }
 })
 const admin=(action)=>one("select intel_patch_admin($1,$2,'reviewed evidence')",[j.id,action])
 const read=()=>one('select intel_patch_read($1,1)',[j.article_id])
 await exec('set role authenticated')
 assert.equal(await read(),null)
 await admin('publish')
 await exec("set app.staff='no'")
 assert.equal((await read()).mode,'rules')
 await exec("set role service_role;update intel_sources set failures=1 where enabled;set role authenticated")
 assert.equal(await read(),null)
 await exec("set role service_role;update intel_sources set failures=0 where enabled;set role authenticated")
 assert.equal(await one('select count(*)::int from intel_patch_jobs'),0)
 await assert.rejects(admin('retry'),/privilege/i)
 await exec("set app.staff='yes'")
 await admin('correct')
 assert.equal(await read(),null)
 await exec('set role service_role')
 await ingest('b')
 assert.equal(await one('select status from intel_patch_jobs where revision=1'),'superseded')
 const next=await claim()
 assert.equal(next.revision,2)
 await exec("update intel_patch_jobs set expires=now()-interval '1 minute' where revision=2")
 const replacement=await claim()
 assert.notEqual(next.lease,replacement.lease)
 await assert.rejects(one("select intel_patch_step($1,$2,'generating','{}')",[next.id,next.lease]),/no rows/)
 await exec("set role authenticated")
 await one("select intel_patch_admin($1,'cancel','cancelled')",[next.id])
 await exec('set role service_role')
 assert.equal(await claim(),null)
 await exec("update intel_patch_policy set rules='new-rules'")
 assert.equal(await one("select status from intel_patch_jobs where revision=2"),'superseded')
 await exec("set role authenticated;select intel_patch_admin(null,'stop','test');set role service_role")
 assert.equal(await claim(),null)
 assert.equal(await one("select count(*)::int from intel_patch_audit"),4)
})
