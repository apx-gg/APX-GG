import test from 'node:test'
import assert from 'node:assert/strict'
import {analysisStatus,canRead,eventsFor,friendsFor,hubUrl,loadLayout,matches,preset,presets,receiptsFor,returnHub,scope,sessionReceipt,tabs,widgets} from '../src/library/hub.ts'
import {locationKey,mediaGame,readDevice,registry} from '../src/library/registry.ts'
import {activityFor,preferred} from '../src/library/launch.ts'
const profile={id:'profile-1',primaryExecutablePath:'D:\\Example\\Example.exe'}
const row={id:'cs2',name:'Counter-Strike 2',profiles:[profile]}
test('Hubs · every destination round-trips with a canonical identity only',()=>{
 for(const tab of tabs)assert.equal(returnHub(hubUrl('cs2',tab)),hubUrl('cs2',tab))
 for(const url of ['https://bad.test','//evil','/library?game=cs2&hub=Play','/library?game=cs2&hub=Studio&exec=x','/library?game=../&hub=Intel'])assert.equal(returnHub(url),'')
 assert.equal(hubUrl('D:\\foo.exe'),'/library')
 assert.ok(matches(row,'Counter Strike 2'))
 assert.ok(!matches(row,'Counter Strike'))
})
test('Hubs · layouts preserve sizes, visibility and order without changing permissions',()=>{
 for(const name of presets)assert.deepEqual(loadLayout(JSON.stringify(preset(name))),preset(name))
 const custom=loadLayout(JSON.stringify({preset:'Customize',cards:['Friends','Friends','invented'],sizes:{Friends:'Expanded'},hidden:['Target'],home:'Sessions',actions:['Studio','Launch'],autoBoostApproved:true}))
 assert.equal(custom.cards.length,widgets.length)
 assert.equal(custom.cards[0],'Friends')
 assert.deepEqual(custom.actions,['Studio'])
 assert.equal(custom.sizes.Friends,'Expanded')
 assert.equal(custom.home,'Sessions')
 assert.deepEqual(custom.hidden,['Target'])
 assert.ok(!('autoBoostApproved' in custom))
 assert.deepEqual(loadLayout('bad json'),preset())
 assert.notEqual(scope('a','cs2'),scope('b','cs2'))
 assert.notEqual(scope('a','cs2'),scope('a','siege'))
})
test('Hubs · only authorized friends and exact game interests are returned',()=>{
 const friends=['a','b','c'].map(id=>({id,games:[{game_id:id==='c'?'siege':'cs2'}]}))
 assert.deepEqual(friendsFor({friends,blocked:[friends[1]]},'cs2'),[friends[0]])
})
test('Hubs · profile, receipt and launch identifiers exclude overlapping unrelated activity',()=>{
 const r={id:'game/abc',profile:profile.id,source:'Gameplay',start:100}
 const list=receiptsFor(row,[r,{...r,profile:'wrong'}])
 assert.deepEqual(list,[r])
 assert.equal(sessionReceipt(list,'abc',profile.id),r)
 assert.equal(sessionReceipt(list,'xyz',profile.id),undefined)
 assert.equal(sessionReceipt(list,'abc','wrong'),undefined)
 const event={profile:profile.id,installation:locationKey(profile),started:null,state:'Timed out'}
 assert.deepEqual(eventsFor(row,[event,{...event,installation:'missing'}]),[event])
 assert.equal(activityFor([event],profile).started,null)
 assert.equal(preferred(row.profiles,'removed'),undefined)
})
test('Hubs · absent sources, simulated Studio events and unavailable analysis',()=>{
 const games=registry([row,{id:'local-1',name:'Other'}])
 assert.ok(games.find(g=>g.id==='cs2').intel)
 assert.ok(!games.find(g=>g.id==='local-1').intel)
 assert.match(analysisStatus,/unavailable/)
 const d=readDevice(null),f={id:'f',eventMarkers:[{gameId:'cs2',eventSource:'test',verification:'simulated'}]}
 assert.equal(mediaGame(f,d),undefined)
 d.media.f='cs2'
 assert.equal(mediaGame(f,d),'cs2')
})
test('Hubs · optional reads stop during protected work and hidden destinations',()=>{
 for(const tab of tabs){
  assert.equal(canRead(tab,false,true),false)
  assert.equal(canRead(tab,true,false),false)
 }
 assert.equal(canRead('Overview',true,true),false)
 assert.equal(canRead('Settings',true,true),false)
 assert.equal(canRead('Performance',true,true),true)
})
