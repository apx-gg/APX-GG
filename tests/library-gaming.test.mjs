import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {GameLaunch} from '../electron/GameLaunch.ts'
import {GamingHistory} from '../electron/GamingHistory.ts'
import {defaults,ingest,update,summary,compare,mediaFor,receiptFor,prune} from '../src/library/gaming.ts'
const prefs={...defaults,tracking:true,media:true,performance:true,notify:true}
const make=()=>({prefs:{...prefs},rows:[]})
const now=Date.now()
function row(id='one'){
 return {profile:'game-1',game:'cs2',installation:'install-a',state:'Running',requested:null,observed:now,session:{id,confirmed:now,changes:[]}}
}
async function journal(t,notify){
 const dir=await mkdtemp(path.join(os.tmpdir(),'apx-session-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const file=path.join(dir,'test.json')
 const log=new GamingHistory(file,notify)
 await log.command({action:'privacy',prefs})
 return {log,file}
}
const profiles=[1,2].map(i=>({id:'game-'+i,name:'Game '+i,libraryGameId:'title-'+i,primaryExecutablePath:'D:\\Games\\Game'+i+'\\Game.exe',installationDirectory:'D:\\Games\\Game'+i,executableNames:['game']}))
test('tracking creates one external session per installation with no automation and cleans up',async t=>{
 const {log}=await journal(t)
 let fn,watching=false,clock=Date.now(),processes=[]
 const snapshot=()=>({available:true,sampledAt:clock,fullIdentity:true,stale:false,processes})
 const svc=new GameLaunch({now:()=>clock,visible:()=>false,controls:{journal(){},set:()=>assert.fail('workload mutation'),read:()=>''},
 monitor:{snapshot,subscribe:f=>{fn=f;return ()=>fn=null},setActive:v=>watching=v},
 publish:items=>log.observe(items,profiles)})
 svc.configure(profiles)
 assert.equal(watching,false)
 svc.track(true)
 const sample=rows=>{clock+=1200;processes=rows;fn(snapshot())}
 const processFor=(i,pid)=>({pid,startedAt:new Date(clock).toISOString(),name:'game',executablePath:profiles[i].primaryExecutablePath})
 sample([{...processFor(0,50),executablePath:'D:\\Steam\\steam.exe'}])
 assert.equal(svc.snapshot().length,0)
 const one=processFor(0,1),two=processFor(1,2)
 sample([one,two]);sample([one,two,{...one,pid:3}])
 const list=()=>log.command({action:'list'})
 assert.equal((await list()).rows.length,2)
 sample([]);sample([])
 assert.equal((await list()).rows.filter(r=>r.state==='Completed').length,2)
 sample([processFor(0,4)])
 assert.equal((await list()).rows.length,3)
 svc.dispose()
 assert.equal(fn,null);assert.equal(watching,false)
 assert.equal((await list()).rows.filter(r=>r.state==='Interrupted').length,1)
})
test('APX identity, duplicates, incomplete recovery and private persistence',async t=>{
 const {file,log}=await journal(t)
 const a=row();a.session.confirmed=Date.now();a.requested=Date.now()
 log.observe([a],profiles);log.observe([a],profiles)
 await log.command({action:'edit',id:'one',favorite:true,note:'personal'})
 const recovered=new GamingHistory(file)
 const state=await recovered.command({action:'list'})
 assert.equal(state.rows.length,1)
 assert.equal(state.rows[0].source,'APX')
 assert.equal(state.rows[0].state,'Interrupted')
 assert.equal(state.rows[0].note,'personal')
 assert.equal(summary(state.rows).total,0)
 assert.equal((await readFile(file,'utf8')).includes('Game.exe'),false)
 await recovered.command({action:'delete',id:'one'})
 assert.equal((await new GamingHistory(file).command({action:'list'})).rows.length,0)
})
test('privacy off, deletion during active observation and no duplicate recap',async t=>{
 const ids=[]
 const {log}=await journal(t,id=>{if(id)ids.push(id)})
 const a=row();a.session.confirmed=Date.now()
 log.observe([a],profiles)
 await log.command({action:'delete',id:a.session.id})
 log.observe([a],profiles)
 assert.equal((await log.command({action:'list'})).rows.length,0)
 const b=row('next');b.session.confirmed=Date.now()
 log.observe([b],profiles);b.state='Exited';b.exited=Date.now()+1000
 log.observe([b],profiles);log.observe([b],profiles)
 assert.deepEqual(ids,['next'])
 await log.command({action:'privacy',prefs:defaults})
 log.observe([row('ignored')],profiles)
 assert.equal((await log.command({action:'list'})).rows.length,1)
})
test('only owned ready recordings, replay children and exact Rig receipts associate',()=>{
 const s=make(),a=row()
 a.session.capture={id:'native',startedAt:now,status:'Recording'}
 a.session.rig={id:'rig'}
 ingest(s,a,'game','Title',0)
 const r=s.rows[0],files=[{id:'1',status:'ready',captureSessionId:'native'},{id:'2',status:'ready',replayOfSessionId:'native'},{status:'ready',captureSessionId:'manual'},{status:'interrupted',captureSessionId:'native'}]
 assert.equal(mediaFor(r,files).length,2)
 assert.equal(r.events.length,2)
 update(s,{action:'edit',id:r.id,omit:'file:1'},now)
 assert.equal(mediaFor(r,files).length,1)
 const receipt={profile:r.profile,id:'game/rig',session:'rig',source:'Gameplay'}
 assert.equal(receiptFor(r,[{...receipt,profile:'other'}]),undefined)
 assert.equal(receiptFor(r,[receipt]),receipt)
 update(s,{action:'privacy',prefs:defaults},now)
 assert.equal(mediaFor(r,files).length,0)
 assert.equal(receiptFor(r,[receipt]),undefined)
 assert.equal(r.events.length,1)
})
test('bounded history and retention exclude interrupted playtime',()=>{
 const s=make()
 for(let i=0;i<510;i++){
  const a=row('s'+i)
  ingest(s,a,'title','Title',0)
  a.state='Exited';a.exited=now+1000;ingest(s,a,'title','Title',0)
 }
 prune(s,now)
 assert.equal(s.rows.length,500)
 assert.equal(summary(s.rows,now+1000).total,500000)
 prune(s,now+91*86400000)
 assert.equal(s.rows.length,0)
 assert.throws(()=>update(s,{action:'privacy',prefs:{...prefs,days:-5}},now))
})
test('missing and incompatible evidence cannot yield performance differences',()=>{
 const a={id:'a',profile:'p',game:'g',installation:'i',start:now,end:now+100,state:'Completed',rig:'a',omit:[]},b={...a,id:'b',rig:'b'}
 assert.ok(compare(a,b,[]).issues.length)
 const rec=(id,n)=>({source:'Gameplay',id:'game/'+id,session:id,profile:'p',context:{machine:{cpu:'cpu',gpu:['gpu'],conditions:{version:'1',cap:'60',graphics:'high',scenario:'solo'}},totals:{}},actions:[],objective:60,frames:{average:n}})
 const records=[rec('a',55),rec('b',56)]
 assert.deepEqual(compare(a,b,records).delta.find(([k])=>k==='Average FPS'),['Average FPS',-1])
 records[1].context.machine.conditions.version='2'
 assert.ok(compare(a,b,records).issues.includes('conditions'))
 assert.equal(compare(a,{...b,installation:'moved'},records).delta,undefined)
})
