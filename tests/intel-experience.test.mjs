import test from 'node:test'
import assert from 'node:assert/strict'
import {briefing,normalize,effective,rank,eligible,selectPersonal} from '../src/intel/personal.ts'
import {coverage,emptyBrief,gameIntel,identities,noticeWindow,onboardingStyles,presetOf,presetScore,presets,widgets,widgetRows} from '../src/intel/experience.ts'
const now=new Date('2026-12-15T12:00:00Z')
const defaults={styles:['Competitive'],platforms:['PC']}
function article(id,game='siege'){
 return {id,game_id:game,state:'verified',reviewed:'2026-12-15T11:00:00Z',opened:'2026-12-15T11:00:00Z',saved_at:'2026-12-15T11:00:00Z',
 published:'2026-12-15T10:00:00Z',retrieved:'2026-12-15T10:05:00Z',title:'Patch notes',revision:1,
 scope:{gameVersion:'1.2',platforms:['PC'],status:'confirmed live',unsafe:false,mixed:false},categories:['Patch notes','Competitive'],
 signals:[{tags:['Equipment','Performance','Known'],impact:'Major gameplay change',relevance:'High',text:'Official excerpt'}]}
}
const settings=normalize({games:{minecraft:{styles:['Casual']}}})
const rows=rank(Array.from({length:8},(_,i)=>article(String(i))),settings,defaults,['siege'],now.getTime())
const snapshot={settings,main:'siege',rows,digest:rows,ready:true,unavailable:0,followed:1}
test('Experience presets round trip without replacing optional creator interests',()=>{
 for(const p of presets){
  const styles=onboardingStyles(['Creating content'],p)
  assert.equal(presetOf(styles),p)
  assert.ok(styles.includes('Creating content'))
  const saved=normalize(JSON.parse(JSON.stringify({styles})))
  assert.deepEqual(effective(saved,defaults,'siege').styles,styles)
 }
 assert.deepEqual(onboardingStyles(['Casual'],'unknown'),['Casual'])
 assert.equal(presetOf(effective(settings,defaults,'minecraft').styles),'Casual')
 assert.equal(presetOf(effective(settings,defaults,'siege').styles),'Competitive')
})
test('Competitive, casual and hybrid prioritize appropriate categories, Customize has no preset bias',()=>{
 for(const tag of ['Known','Equipment','Character','Performance','Movement','Balance'])assert.ok(presetScore(['Competitive'],[tag],'')>0)
 for(const tag of ['Community','Seasonal','Cosmetic','Game mode','Events'])assert.ok(presetScore(['Casual'],[tag],'')>0)
 const hybrid=identities('Hybrid',false)
 assert.equal(presetScore(hybrid,['Competitive'],''),presetScore(hybrid,['Events'],''))
 assert.equal(presetScore(identities('Customize',false),['Competitive'],''),0)
})
test('Cited implications retain original evidence and respect custom topics',()=>{
 const claims=[{text:'rank change',tags:['Ranked'],citation:{source:'official'}},{text:'cosmetics',tags:['Cosmetic'],citation:{source:'official'}}]
 assert.equal(selectPersonal(claims,effective(settings,defaults,'siege'))[0],claims[0])
 assert.deepEqual(selectPersonal(claims,effective(settings,defaults,'minecraft')),[claims[1]])
 assert.deepEqual(selectPersonal(claims,effective(normalize({styles:[],topics:['Ranked']}),defaults,'cs2')),[claims[0]])
})
test('Only fresh sources permit caught-up messaging',()=>{
 const src={game_id:'siege',method:'steam',enabled:true,verified:true,minutes:60,succeeded:now.toISOString()}
 assert.deepEqual(coverage(['siege'],[src],+now),[])
 for(const patch of [{verified:false},{failures:1},{enabled:false},{succeeded:null},{succeeded:'2026-12-10T01:00:00Z'},{succeeded:'invalid'}]){
  assert.deepEqual(coverage(['siege'],[{...src,...patch}],+now),['siege'])
 }
 assert.match(emptyBrief(true,1,1),/unavailable or stale/)
 assert.equal(emptyBrief(true,0,1),"You're all caught up.")
 assert.match(emptyBrief(true,0,0),/Follow/)
})
test('Major-only briefings respect revision deduplication, disabled mode and eligibility',()=>{
 const other={...rows[1],major:false}
 assert.deepEqual(briefing([rows[0],other],null,now,'Major updates only'),[rows[0]])
 assert.deepEqual(briefing(rows,null,now,'Off'),[])
 assert.deepEqual(briefing([{...rows[0],a:{...rows[0].a,briefed:1}}],null,now),[])
})
test('Six widgets use one ranked snapshot and honor layout limits, visibility and verification',()=>{
 for(const key of widgets){
  assert.equal(widgetRows(snapshot,key,'compact').length,1)
  assert.equal(widgetRows(snapshot,key,'standard').length,3)
  assert.ok(widgetRows(snapshot,key,'expanded').length>3)
  assert.deepEqual(widgetRows({...snapshot,settings:{...settings,hidden:[key]}},key,'expanded'),[])
 }
 assert.deepEqual(widgetRows({...snapshot,rows:[{...rows[0],live:false,event:false}]},'Recently published','standard'),[])
 assert.equal(rows.length,8)
})
test('Library selectors enforce canonical IDs, current evidence and supported channels',()=>{
 for(const channel of ['Patch notes','Gameplay changes','Performance','Known issues','Competitive']){
  assert.equal(gameIntel(rows,'siege',channel).length,8)
  assert.deepEqual(gameIntel(rows,'Rainbow Six Siege',channel),[])
  assert.deepEqual(gameIntel([{...rows[0],live:false,event:false}],'siege',channel),[])
 }
})
test('Deferred notifications survive gameplay only when configured and pass DND and seen checks',()=>{
 const q={enabled:true,game:true,dnd:false,optional:true}
 assert.deepEqual(eligible(rows,'Major updates only',q),[])
 assert.deepEqual(noticeWindow(rows,false,+now),[])
 const resumed=noticeWindow(rows,true,+now)
 assert.equal(eligible(resumed,'Major updates only',{...q,game:false}).length,8)
 assert.deepEqual(eligible(resumed,'Major updates only',{...q,game:false,dnd:true}),[])
 assert.deepEqual(eligible([{...rows[0],a:{...rows[0].a,notified:1}}],'Major updates only',{...q,game:false}),[])
})
