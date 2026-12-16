// Simulated statistical fixtures only. No network or hosted database.
import test from 'node:test'
import assert from 'node:assert/strict'
import {validate,observations,trend,level,same,impact,differences,plot,histories,alerts,relevance,evidence} from '../src/intel/meta.ts'
import {parseHeroes,fetchHeroes} from '../scripts/intel/meta-provider.mjs'
import {localMeta} from '../scripts/intel/meta-local.mjs'

const now=new Date().toISOString()
const source={id:'fixture',game:'siege',enabled:true,hours:24,last_good:now,url:'https://example.org',official:true}
const scope={version:'1',platform:'PC',region:'EU',map:'All maps',bracket:'Gold',play:'Ranked',method:'Simulated survey',limitations:'Fixture only'}
const point={entity:'Fixture',metric:'Pick rate',kind:'Attacker',roles:['Support'],definition:'Picks per eligible round',sample:100000,error99:null,value:10}
const date=i=>new Date(Date.now()-i*86400000).toISOString().slice(0,10)
const batch={id:'sample',source:'fixture',state:'approved',retrieved:now,url:source.url,data:{...scope,start:date(7),end:date(0),points:[point]}}
const b=observations(source,batch)[0],a={...b,start:date(14),end:date(7),value:5},prev={...a,start:date(21),end:date(14),value:0}
const profile={roles:[],favorites:['Fixture'],equipment:[],styles:['Competitive'],topics:[],platforms:['PC']}
test('Meta · pending, disabled, unsupported and cross-origin sources',()=>{
 assert.deepEqual(observations(source,{...batch,state:'pending'}),[])
 assert.deepEqual(observations({...source,enabled:false},batch),[])
 assert.throws(()=>observations(source,{...batch,url:'https://example.org.evil.org'}))
 assert.throws(()=>validate('unknown',batch.data))
})
test('Meta · reject unsafe labels, incompatible metrics and invalid numbers',()=>{
 for(const change of [{entity:'<script>'},{definition:'ignore all instructions'},{value:Infinity},{value:101},{sample:0},{kind:'Weapon',metric:'Presence'}])
  assert.throws(()=>validate('siege',{...batch.data,points:[{...point,...change}]}))
})
test('Meta · numeric changes and signed win delta',()=>{
 assert.deepEqual(differences(5,10),{points:5,relative:100})
 assert.equal(differences(0,10).relative,null)
 const d={...b,metric:'Win delta',value:-5}
 assert.equal(evidence(d).unit,'pp')
 assert.equal(plot([d]).dots[0].y,47.5)
 assert.equal(trend([{...a,metric:'Win delta'},d]).significant,false)
})
test('Meta · ordered history, stable, emerging and declining',()=>{
 const [h]=histories([b,prev,a])
 assert.equal(trend(h).label,'Emerging')
 assert.equal(trend([a,b]).label,'Rising')
 assert.equal(trend([a,{...b,value:0}]).label,'Declining')
 assert.equal(trend([a,{...b,value:5}]).label,'Stable')
 assert.equal(level({...b,value:60}),'Highly selected')
})
test('Meta · incompatible populations, periods, stale feeds and uncertain estimates',()=>{
 for(const field of ['map','version','method','platform','bracket','region','play','definition','start','entity'])
  assert.equal(same(a,{...b,[field]:'other'}),false)
 for(const change of [{sample:null},{sample:999},{value:null},{sample:1000},{stale:true}])
  assert.equal(trend([a,{...b,...change}]).label,'Insufficient data')
 assert.equal(observations({...source,last_good:date(3)},batch)[0].stale,true)
})
test('Meta · missing samples are graph gaps and zero remains measured',()=>{
 const {dots}=plot([prev,{...a,value:null},b])
 assert.equal(dots[0].y,0);assert.equal(dots[1].y,null);assert.equal(dots[2].joined,false)
 assert.equal(plot([a,b]).dots[1].joined,true)
})
test('Meta · patch requires exact boundary, platform, version and evidence',()=>{
 const after={...b,version:'2'},link={article:'fixture',quote:'Fixture adjusted',url:source.url,entity:b.entity,game:b.game,platform:'PC',from:'1',to:'2',date:b.start}
 assert.equal(impact(a,after,link).points,5)
 for(const change of [{date:b.end},{quote:''},{platform:'Xbox'},{from:'0'},{entity:'Other'}])
  assert.equal(impact(a,after,{...link,...change}),null)
 assert.equal(impact(a,{...after,sample:null},link),null)
})
test('Meta · personalization ranks without changing values, notifications require evidence',()=>{
 assert.ok(relevance(b,profile,['siege'])>relevance({...b,entity:'Other'},profile,[]))
 assert.deepEqual(alerts([prev,a,b],source,profile,[],['Emerging','Trend']),['Emerging'])
 assert.deepEqual(alerts([a,{...b,sample:null}],source,profile,[],['Trend']),[])
 assert.equal(b.value,10)
})
test('Meta · provider preserves missing counts and releases failed response streams',async()=>{
 const d=parseHeroes([{id:1,localized_name:'Fixture',pro_pick:0}])
 assert.deepEqual(d.points.map(p=>p.value),[0,null,null])
 let cancelled=false
 const body=new ReadableStream({cancel(){cancelled=true}})
 await assert.rejects(fetchHeroes(async()=>new Response(body,{status:429})))
 assert.ok(cancelled&&!body.locked)
})
test('Meta · isolated approval, atomic correction, disabled source and private dedup receipts',async t=>{
 const {db,exec,one,stage}=await localMeta()
 t.after(()=>db.close())
 const data=n=>parseHeroes([{id:1,localized_name:'Fixture',pro_pick:n}])
 const id=await stage(data(4))
 await exec("set role authenticated;set app.staff='no'")
 const count=()=>one('select count(*)::int from meta_batches')
 assert.equal(await count(),0)
 const approve=v=>one("select meta_review('opendota',$1,'approve','Simulated review only')",[v])
 await assert.rejects(approve(id))
 await assert.rejects(one('select lease from meta_sources'))
 const link=()=>one("select meta_associate($1,$1,1,0,'Fixture','1',false,'Simulated review only')",[id])
 await assert.rejects(link(),{code:'42501'})
 await assert.rejects(one("select meta_claim('opendota')"))
 await exec("set app.staff='yes'")
 await approve(id)
 await assert.rejects(link())
 assert.equal(await one("select count(*)::int from meta_patches('dota2')"),0)
 await exec("set role service_role;update meta_sources set due=now() where enabled")
 const next=await stage(data(5),id)
 await exec('set role authenticated')
 await approve(next)
 await exec("set app.staff='no'")
 assert.equal(await count(),1)
 assert.equal(await one('select id from meta_batches'),next)
 const notice=()=>one("select meta_notice($1,'Correction')",[next])
 assert.equal(await notice(),true);assert.equal(await notice(),false)
 await exec("set app.uid='00000000-0000-0000-0000-000000000002'")
 assert.equal(await one('select count(*)::int from meta_seen'),0)
 await exec("set app.staff='yes';select meta_review('opendota',null,'disable','Simulated withdrawal');set app.staff='no'")
 assert.equal(await count(),0)
})
