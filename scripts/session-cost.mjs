// Synthetic journal overhead only. Uses a new private temp directory, no APX profile.
import {mkdtemp,rm,stat} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {GamingHistory} from '../electron/GamingHistory.ts'
import {defaults} from '../src/library/gaming.ts'
const dir=await mkdtemp(path.join(os.tmpdir(),'apx-history-cost-'))
try{
 const file=path.join(dir,'history.json'),log=new GamingHistory(file)
 await log.command({action:'privacy',prefs:{...defaults,tracking:true}})
 const profiles=[{id:'game-1',name:'Fixture'}],events=[]
 const mem=process.memoryUsage().rss,cpu=process.cpuUsage(),start=performance.now()
 for(let n=0;n<200;n++){
  const t=Date.now()
  const a={game:'fixture',installation:'install-test',profile:'game-1',requested:null,state:'Running',session:{id:crypto.randomUUID(),confirmed:t,changes:[]}}
  events.unshift(a);events.length=Math.min(events.length,100)
  log.observe(events,profiles)
  await log.flush()
  a.state='Exited';a.exited=Date.now()
  log.observe(events,profiles)
  await log.flush()
 }
 const used=process.cpuUsage(cpu)
 console.log({wallMs:performance.now()-start,cpuMs:(used.user+used.system)/1000,rssDeltaBytes:process.memoryUsage().rss-mem,fileBytes:(await stat(file)).size,rows:(await log.command({action:'list'})).rows.length})
}finally{await rm(dir,{recursive:true,force:true})}