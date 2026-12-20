// Disposable schema and real public Steam announcements. Never uses hosted credentials.
import {localMeta} from './meta-local.mjs'
import {runOnce} from './operations.mjs'
const {db,one,exec}=await localMeta(undefined,true)
try{
 const rpc=(name,args)=>one('select '+name+'('+Object.keys(args).map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(args))
 const {rows}=await db.query("select id from intel_sources where method='steam' order by id")
 await exec("set role authenticated;select ops_control('dispatcher','start');reset role")
 for(const {id} of rows){
  await exec('set role authenticated')
  await rpc('intel_configure',[id,true,true,120,true])
  await rpc('ops_control',['feed/'+id,'enable'])
  await exec('reset role')
 }
 await exec('set role service_role')
 for(let i=0;i<rows.length;i++)console.log(await runOnce(rpc))
 await exec('reset role')
 console.table((await db.query("select source_id,additions,duplicates,failure from intel_jobs order by source_id")).rows)
 await exec('set role authenticated')
 console.table((await db.query("select game_id,count(*) articles,count(*) filter(where 'Patch notes'=any(categories)) patches,max(retrieved) retrieved from intel_articles where state in ('verified','revised','corrected') and scope->>'status' in ('announced','confirmed live','testing','scheduled','proposed') group by game_id")).rows)
 await exec('reset role')
 if(await one('select count(*) from intel_jobs where failure is null and finished is not null')!=rows.length)process.exitCode=1
}finally{await db.close()}
