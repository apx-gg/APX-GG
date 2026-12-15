import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize,effective,rank,selectPersonal,briefing,eligible,due,watchEpoch,schemas,applicable} from '../src/intel/personal.ts'
const now=new Date('2026-12-15T12:00:00Z')
const defaults={styles:['Competitive'],platforms:['PC']}
const prefs=normalize({games:{siege:{roles:['Support'],favorites:['Smoke'],topics:['Performance'],tier:'Primary'},minecraft:{styles:['Casual'],depth:'Quick'}}})
const source={status:'confirmed live',platforms:['PC'],gameVersion:'5.1',unsafe:false,mixed:false}
const claim={id:0,text:'Updated Smoke support utility',tags:['Performance','Fix'],relevance:'Moderate',impact:'Bug fix',citation:{quote:'Updated Smoke support utility',revision:2}}
function item(id,patch={}){
 return {id,game_id:'siege',title:id,revision:2,scope:source,state:'verified',published:'2026-12-13T00:00:00Z',retrieved:'2026-12-14T00:00:00Z',
 reviewed:'2026-12-14T00:00:00Z',categories:['Ranked'],signals:[claim],...patch}
}
const ranked=(items,p=prefs)=>rank(items,p,defaults,['siege','minecraft'],now.getTime())
test('Per-game styles inherit APX defaults, allow hybrid overrides and disable inferred preferences',()=>{
 assert.deepEqual(effective(prefs,defaults,'siege').styles,['Competitive'])
 const casual=effective(prefs,defaults,'minecraft')
 assert.deepEqual(casual.styles,['Casual'])
 assert.equal(casual.depth,'Quick')
 assert.deepEqual(casual.roles,[])
 assert.equal(schemas.minecraft,undefined)
 assert.ok(!schemas.valorant.roles.includes('Anchoring'))
 assert.deepEqual(effective(normalize({inherit:false}),defaults,'siege').styles,[])
 assert.deepEqual(effective(normalize({styles:[]}),defaults,'siege').styles,[])
 assert.deepEqual(normalize(JSON.parse(JSON.stringify(prefs))),prefs)
})
test('Deterministic competitive, casual, creator and hybrid ranking with tie breaks',()=>{
 const candidates=['Competitive','Gameplay','Developer'].map(t=>item(t,{categories:[t]}))
 for(const [style,topic] of [['Competitive','Competitive'],['Casual','Gameplay'],['Creating content','Developer']]){
  const p=normalize({styles:[style]})
  assert.equal(ranked(candidates,p)[0].a.id,topic)
 }
 const hybrid=normalize({styles:['Competitive','Creating content']})
 assert.deepEqual(ranked(candidates,hybrid).map(r=>r.a.id),['Competitive','Developer','Gameplay'])
 assert.deepEqual(ranked(candidates,hybrid),ranked([...candidates].reverse(),hybrid))
 assert.ok(ranked(candidates)[0].reasons.some(r=>r.includes('Smoke')))
})
test('Explicit votes adjust similar items only inside the same game and can be disabled',()=>{
 const a=item('a',{feedback:'More like this'}),b=item('b'),c=item('c',{game_id:'minecraft'})
 const get=(p,id)=>ranked([a,b,c],p).find(r=>r.a.id===id).score
 const disabled={...prefs,learning:false}
 assert.ok(get(prefs,'b')>get(disabled,'b'))
 assert.equal(get(prefs,'c'),get(disabled,'c'))
 a.feedback='Less like this'
 assert.ok(get(prefs,'b')<get(disabled,'b'))
 for(const feedback of ['Not relevant','Hide this article'])assert.deepEqual(ranked([item('x',{feedback})]),[])
})
test('Follow, platform, authority and uncertainty gates precede preference scoring',()=>{
 for(const patch of [{game_id:'other'},{scope:{...source,platforms:['PS5']}},{scope:{...source,mixed:true}},{scope:{...source,unsafe:true}},
 {scope:{...source,status:'unconfirmed'}},{scope:{...source,status:'disputed'}},{state:'outdated'},{state:'unverified'},{superseded_by:'other'}]){
  assert.deepEqual(ranked([item('bad',{...patch,feedback:'More like this'})]),[])
 }
 for(const patch of [{gameVersion:null},{platforms:[]},{platforms:['PC','Xbox']},{status:'proposed'},{status:'testing'}]){
  assert.equal(ranked([item('unknown',{scope:{...source,...patch}})])[0].live,false)
 }
 assert.equal(applicable(item('pc'),effective(prefs,defaults,'siege')),'match')
})
test('Personal section retains original claim objects, citations and exact term boundaries',()=>{
 const g=effective(prefs,defaults,'siege')
 const hits=selectPersonal([claim,{tags:[],text:'Smokeless'}],g)
 assert.equal(hits.length,1)
 assert.equal(hits[0],claim)
 assert.equal(hits[0].citation.quote,claim.text)
 assert.deepEqual(selectPersonal([claim],effective(prefs,defaults,'minecraft')),[])
})
test('Local-day briefing, weekly cutoff and manual control do not use elapsed 24-hour windows',()=>{
 const local=new Date(2026,2,9,0,1)
 const previous=new Date(2026,2,8,23,59).toISOString()
 assert.equal(due('Daily',previous,local),true)
 assert.equal(due('Weekly',previous,local),false)
 assert.equal(due('Daily',local.toISOString(),local),false)
 assert.equal(due('Off',null,local),false)
 assert.equal(due('Manual',previous,local),true)
})
test('Briefings omit unsupported, unchanged and stale entries and include reviewed corrections and upcoming events',()=>{
 const items=[item('repeat',{briefed:2}),item('old',{reviewed:'2026-11-01'}),item('unknown',{reviewed:null}),
 item('correction',{briefed:1,scope:{...source,correction:true}}),item('upcoming',{categories:['Events'],scope:{...source,status:'scheduled'}})]
 assert.deepEqual(briefing(ranked(items),null,now).map(r=>r.a.id).sort(),['correction','upcoming'])
 assert.deepEqual(briefing(ranked(items),'2026-12-14T01:00:00Z',now),[])
 assert.deepEqual(briefing([],null,now),[])
})
test('Do Not Disturb, quiet resource policy and deduplication suppress reminders',()=>{
 const rows=ranked([item('fresh',{notified:1}),item('seen',{notified:2}),item('unpublished',{reviewed:null})])
 const q={enabled:true,optional:true,game:false,dnd:false}
 for(const patch of [{enabled:false},{optional:false},{game:true},{dnd:true}])assert.deepEqual(eligible(rows,'All followed game updates',{...q,...patch}),[])
 for(const mode of ['Disabled','Major updates only','Server maintenance','Competitive announcements'])assert.deepEqual(eligible(rows,mode,q),[])
 for(const mode of ['Performance fixes','All followed game updates','Daily briefing only'])assert.deepEqual(eligible(rows,mode,q).map(r=>r.a.id),['fresh'])
})
test('Revision signals invalidate cached results once and unmount cancels pending refresh',async()=>{
 let fire,count=0,removed=0
 const close=watchEpoch(fn=>{fire=fn;return ()=>removed++},()=>count++,1)
 fire();fire()
 await new Promise(resolve=>setTimeout(resolve,10))
 assert.equal(count,1)
 fire();close();fire()
 await new Promise(resolve=>setTimeout(resolve,10))
 assert.equal(count,1)
 assert.equal(removed,1)
})
