// Explicit local integration check. No hosted database, credentials or persistent articles.
import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import {runBatch} from './provider.mjs'
const db=new PGlite()
try{
 await db.exec(`create role authenticated; create role anon; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$select null::uuid$$;
 create function public.is_apx_feedback_admin() returns boolean language sql as $$select false$$;`)
 await db.exec(readFileSync('supabase/migrations/20270123000000_apx_intel.sql','utf8'))
 await db.exec("update intel_sources set enabled=true,verified=true where method='steam'")
 const {rows}=await db.query('select intel_claim() as source')
 const failures=await runBatch(rows.map(r=>r.source),({job},result)=>db.query('select intel_finish($1,$2)',[job,JSON.stringify(result)]))
 console.table((await db.query('select source_id, additions, duplicates, failure from intel_jobs order by source_id')).rows)
 console.log((await db.query('select count(*) as articles, count(distinct game_id) as games from intel_articles')).rows)
 if(failures.length||!rows.length)process.exitCode=1
}finally{await db.close()}
