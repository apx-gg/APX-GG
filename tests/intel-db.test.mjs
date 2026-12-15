import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

test('Intel migration enforces user, reviewer and ingestion boundaries and atomic history',async t=>{
 const db=new PGlite()
 t.after(()=>db.close())
 const run=sql=>db.exec(sql)
 const rows=async sql=>(await db.query(sql)).rows
 const one=async sql=>Object.values((await rows(sql))[0])[0]
 const user='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002'
 await run(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${user}'),('${other}');
 create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
 create function public.is_apx_feedback_admin() returns boolean language sql as $$select current_setting('app.staff')='yes'$$;
 set app.uid='${user}';set app.staff='no';`)
 await run(readFileSync('supabase/migrations/20270123000000_apx_intel.sql','utf8'))
 await run('set role anon')
 await assert.rejects(run('select * from intel_articles'),/permission denied/)
 await run('set role authenticated')
 assert.equal(await one('select count(*)::int from intel_games'),15)
 await assert.rejects(run('select intel_claim()'),/permission denied/)
 await assert.rejects(run('update intel_sources set enabled=true'),/permission denied/)
 const config="select intel_configure('cs2-steam',true,true,30,true)"
 await assert.rejects(run(config),/insufficient|privilege/i)
 await run(`insert into intel_preferences(user_id,game_id,following) values ('${user}','cs2',true);
 insert into intel_notifications(user_id) values ('${user}');
 set app.uid='${other}'`)
 for(const table of ['preferences','notifications'])assert.equal(await one('select count(*)::int from intel_'+table),0)
 await assert.rejects(run(`insert into intel_preferences(user_id,game_id,following) values ('${user}','apex',true)`),/security/)
 await run("set app.staff='yes';"+config+"; set role service_role")
 const claim=async()=> (await one('select intel_claim()')).job
 const finish=(job,result)=>db.query('select intel_finish($1,$2)',[job,JSON.stringify(result)])
 const first=await claim()
 assert.deepEqual(await rows('select intel_claim()'),[])
 const item={gid:'123',title:'Patch',categories:['Patch notes'],digest:'a',url:'https://store.steampowered.com/news/externalpost/steam_community_announcements/123'}
 await assert.rejects(finish(first,{items:[item,{...item,categories:['Invalid']}]}),/Invalid category/)
 assert.equal(await one('select count(*)::int from intel_articles'),0)
 await finish(first,{items:[item]})
 await assert.rejects(finish(first,{items:[]}),/Inactive lease/)
 const reset="update intel_sources set due=now(),attempted=null where enabled"
 await run(reset)
 await finish(await claim(),{items:[item]})
 assert.equal(await one('select sum(duplicates)::int from intel_jobs'),1)
 await run(reset)
 await finish(await claim(),{items:[{...item,digest:'b',title:'Changed'}]})
 assert.equal(await one('select count(*)::int from intel_revisions'),2)
 await run(reset)
 await finish(await claim(),{failure:'HTTP 429',delay:7200})
 assert.equal(await one("select retry_after>now()+interval '119 minutes' from intel_sources where enabled"),true)
 await run(reset)
 assert.deepEqual(await rows('select intel_claim()'),[])
 await run(`set role authenticated;set app.staff='no';insert into intel_saved(user_id,article_id) select '${other}',id from intel_articles;set app.uid='${user}'`)
 assert.equal(await one('select title from intel_articles'),'Changed')
 for(const table of ['jobs','reviews','saved','revisions'])assert.equal(await one('select count(*)::int from intel_'+table),0)
 await run("set app.staff='yes';select intel_configure('cs2-steam',false,false,60,false);set app.staff='no'")
 assert.deepEqual(await rows('select * from intel_articles'),[])
})
