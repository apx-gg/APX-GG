import {localMeta} from './meta-local.mjs'
import {endpoint} from './provider.mjs'
import {writeFileSync} from 'node:fs'
const {db}=await localMeta(undefined,true)
try{
 const rows=async sql=>(await db.query(sql)).rows
 const games=await rows('select id from intel_games order by id')
 const sources=await rows(`select game_id game,id,method kind,name owner,url,minutes,limitation rights,app_id,enabled,verified from intel_sources
 union all select game,id,'stats',owner,url,hours*60,rights,null,enabled,null from meta_sources
 union all select game,id,'competition',owner,url,hours*60,rights,null,enabled,null from comp_sources order by 1,3,2`)
 let report='# Intel clean-install registry\n\nStatic URL checks only. No production permissions inferred. Intervals in minutes are local policy. All providers require current rights, quota and freshness review. A feed can carry patch articles without guaranteeing patch coverage. No verified pro statistics or live scoring.\n\n|Game|Announcements|Patch|Statistics|Competition|Pro stats|Live|\n|---|---|---|---|---|---|---|'
 for(const {id} of games){
  const s=sources.filter(x=>x.game===id),has=k=>s.some(x=>x.kind===k)
  report+='\n|'+[id,has('steam')?'Steam adapter':has('link')?'Link':'—',has('steam')?'Conditional':'—',has('stats')?'Registered':'—',has('competition')?'Review only':'—','—','—'].join('|')+'|'
 }
 report+='\n\n## Registered endpoints\n'
 for(const s of sources){
  const u=new URL(s.url)
  if(u.protocol!=='https:'||u.username||u.password||s.kind==='steam'&&endpoint(s.app_id)!==s.url)throw Error(s.id)
  report+='\n- '+s.game+' / '+s.kind+' / ['+s.id+']('+s.url+') · '+s.owner+' · '+s.minutes+' min · '+(s.enabled?'enabled':'off')+' · '+s.rights
 }
 console.log(games.length,sources.length,sources.filter(s=>s.enabled).length)
 writeFileSync('docs/apx-intel-source-audit.md',report+'\n')
}finally{await db.close()}
