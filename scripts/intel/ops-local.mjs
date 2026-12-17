// Disposable PostgreSQL WASM and synthetic responses only.
import {localMeta} from './meta-local.mjs'
export const actor='00000000-0000-0000-0000-000000000001'
export const fixture=(body='Updated movement speed from 2 m/s to 3 m/s.',gid='123')=>({
 feed_type:1,feedname:'steam_community_announcements',gid,title:'Patch 4.2 now live on PC',
 url:'https://store.steampowered.com/news/externalpost/steam_community_announcements/'+gid,
 appid:730,date:1700000000,contents:body
})
export const response=(items=[fixture()])=>Response.json({appnews:{appid:730,newsitems:items}},{headers:{etag:'fixture'}})
export async function sandbox(){
 const local=await localMeta()
 const {exec,one}=local
 await exec(`reset role;update intel_sources set verified=true,enabled=true,due=now() where id='cs2-steam';
 insert into intel_reviews(source_id,reviewer,decision) values('cs2-steam','${actor}','{"verified":true}');
 update intel_patch_policy set enabled=true,since_at='2000-01-01';
 set role authenticated;select ops_control('dispatcher','start');select ops_control('feed/cs2-steam','enable');set role service_role`)
 const rpc=(name,args)=>one('select '+name+'('+Object.keys(args).map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(args))
 const claim=()=>rpc('ops_claim',{rule_version:'patch-1.rules-1'})
 const advance=()=>exec(`reset role;update intel_sources set due=now(),attempted=null,retry_after=null where id='cs2-steam';update intel_lanes set attempted=null,next_at=now();update intel_work set due=now() where finished is null;set role service_role`)
 return {...local,rpc,claim,advance}
}
