// Offline simulation. No credentials, hosted routes, external provider or paid service.
import {sandbox,fixture,response} from './ops-local.mjs'

import {extract} from './provider.mjs'
import {parseHeroes} from './meta-provider.mjs'
import {checkEntry} from '../../src/intel/competitive.ts'
import {rank,eligible,normalize} from '../../src/intel/personal.ts'
import {RevisionCache} from '../../src/intel/operations.ts'
import {answer} from '../../supabase/functions/ask-intel/engine.ts'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {cpus} from 'node:os'
const {db,exec,one,rpc,claim}=await sandbox()
const cpu=process.cpuUsage(),mem=process.memoryUsage().rss
console.log('Synthetic only',process.version,process.platform,process.arch,cpus().length,'logical processors. PGlite single backend.')
async function load(label,n,fn){
 const start=performance.now(),latencies=[]
 const rows=await Promise.allSettled(Array.from({length:n},async(_,i)=>{
  const t=performance.now()
  try{return await fn(i)}finally{latencies.push(performance.now()-t)}
 }))
 const seconds=(performance.now()-start)/1000
 latencies.sort((a,b)=>a-b)
 const errors=rows.filter(r=>r.status==='rejected')
 console.log(label,n,'ops',Math.round(n/seconds)+'/s','p95 ms',latencies[Math.ceil(.95*n)-1].toFixed(2),'unexpected errors',errors.length)
 if(errors.length)throw errors[0].reason
 return rows.map(r=>r.value)
}
try{
 const chunks=await load('feed batches of 20',250,i=>extract({appnews:{appid:730,newsitems:Array.from({length:20},(_,k)=>fixture(undefined,String(1+i*20+k)))}},730))
 const pool=chunks.flat().slice(0,160).map(a=>({...a,id:a.gid,revision:1,game_id:'cs2',reviewed:true,signals:[],state:'verified',published:new Date().toISOString(),scope:{status:'confirmed live',unsafe:false,mixed:false,platforms:['PC'],gameVersion:'4.2'}}))
 const profiles=await load('personal feeds',100,()=>rank(pool,normalize({platforms:['PC']}),{platforms:[],styles:[]},['cs2'],Date.now()))
 const notices=await load('notification batches',500,i=>eligible(profiles[i%100],'All followed game updates',{enabled:true,game:false,optional:true,dnd:false}).length)
 console.log('Notification candidates',notices.reduce((a,b)=>a+b,0))
 assert.ok(notices[0]>0)
 const cache=new RevisionCache(),signal=new AbortController().signal
 await load('duplicate cache readers',1000,()=>cache.read('public','feed',signal,async()=>pool))
 assert.equal(cache.misses,1);cache.clear()
 await cache.read('public','feed',signal,async()=>pool)
 assert.equal(cache.misses,2)
 const source={enabled:true,game:'siege',id:'ubi',url:'https://www.ubisoft.com/en-us/esports/rainbow-six/siege'}
 await load('competitive validation',1000,i=>{
  const proof={name:'Fixture '+i,kind:'Match',status:'Confirmed',published:'2025-01-01T00:00:00Z'}
  return checkEntry({...proof,proof,excerpt:Object.values(proof).join(' '),url:source.url,key:'match:t'+i,refs:[]},source)
 })
 const stats=await load('stat batches of 300',60,()=>parseHeroes(Array.from({length:100},(_,i)=>({id:i+1,localized_name:'Hero '+i,pro_pick:20,pro_win:4,pro_ban:2}))))
 const ask=(i,provider)=>answer({game:'dota2',question:'Hero '+i+' pick count',mode:'Quick'},{mode:'Quick',model:'selector',items:3,cap:4096,context_size:1,provider:'simulation'},[{id:'dota2',title:'Dota 2',aliases:[]}],
 {personal:false,articles:[],events:[],links:[],stats:[{source:{id:'fixture',owner:'Synthetic fixture',enabled:true,url:'https://example.org/',game:'dota2',hours:24,last_good:new Date().toISOString()},batch:{data:stats[0],source:'fixture',retrieved:new Date().toISOString(),id:'demo',url:'https://example.org/',state:'approved'}}]},signal,provider)
 const replies=await load('simulated conversations',60,i=>ask(i))
 assert.ok(replies.every((r,i)=>r.facts[0]?.text.startsWith('Hero '+i+' ·')),JSON.stringify(replies.find(r=>!r.facts.length)))
 await load('provider outages',20,async i=>assert.rejects(ask(i,async()=>{throw Error('offline')}),/offline/))
 const winners=await load('job contenders',40,()=>claim())
 assert.equal(winners.filter(Boolean).length,1)
 const {jid,token}=winners.find(Boolean)
 await rpc('ops_complete',{jid,token,result:{items:extract(await response().json(),730)}})
 await exec("reset role;update ask_config set parallel=5;insert into auth.users select gen_random_uuid() from generate_series(1,40)")
 const users=(await db.query('select id from auth.users limit 40')).rows
 await exec('set role service_role')
 const admitted=await load('budget contenders',40,async i=>{
  try{return await one("select ops_ask($1,'Quick',$2)",[users[i].id,randomUUID()])}
  catch(e){if(!e.message.includes('Budget'))throw e;return null}
 })
 assert.equal(admitted.filter(Boolean).length,5)
 console.log('Five admitted, 35 expected denials. Cache hits',cache.hits,'job winners',winners.filter(Boolean).length)
 const delta=process.cpuUsage(cpu)
 console.log('Node CPU ms',Math.round((delta.user+delta.system)/1000),'RSS change MiB',Math.round((process.memoryUsage().rss-mem)/1048576))
}finally{await db.close()}
