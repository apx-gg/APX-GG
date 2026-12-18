import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {windows,RigGameDiscovery} from './discovery-fixture.mjs'
import {tmpdir} from 'node:os'
import {registry,identify,locationKey,installationState,library,readPrefs,readDevice,key,register,candidate,validExe,mediaGame} from '../src/library/registry.ts'
const c=registry([{id:'siege',name:'Rainbow Six Siege X'},{id:'cs2',name:'Counter-Strike 2'}])
const file={name:'Game',path:'C:\\Games\\Siege\\Game.exe'}
const game=candidate(file),profile=register(game,'R6 Siege',file.path,[])
test('Library · canonical aliases, conflicting identities and Intel links',()=>{
 assert.equal(identify(c,'R6 Siege'),'siege')
 assert.equal(identify(c,'Different localization',[{launcher:'steam',id:'730'}]),'cs2')
 assert.equal(identify(c,'CS2',[{launcher:'steam',id:'730?run'}]),undefined)
 assert.equal(c.find(x=>x.id==='siege').intel,true)
})
test('Library · multiple installations preserve original Rig ids, targets and history',()=>{
 const profiles=[{...profile,target:{fps:144}},{...profile,id:'second',name:'Rainbow Six Siege',primaryExecutablePath:'D:\\Game.exe'}]
 const old=structuredClone(profiles)
 const rows=library(c,profiles,readPrefs(null),readDevice(null),['siege'],[{profileId:'second',endedAt:123}])
 assert.equal(rows.length,1);assert.equal(rows[0].profiles.length,2);assert.equal(rows[0].played,123)
 assert.deepEqual(profiles,old)
})
test('Library · manual registration never approves boost, accepts unrelated paths or repeats',()=>{
 assert.equal(profile.autoBoostApproved,false)
 assert.throws(()=>register(game,'Game',file.path,[profile]))
 assert.throws(()=>register(game,'Game','D:\\Other.exe',[]))
 for(const s of ['x.exe','C:\\..\\file.exe','C:\\Game.exe:other.exe','C:\\file.cmd','\\\\server\\file.exe'])assert.equal(validExe(s),false)
})
test('Library · scoped preference round trip, collections, unavailable installations and hidden favorites',()=>{
 assert.notEqual(key('a'),key('b'));assert.notEqual(key('a'),key('a',true))
 const p=readPrefs(JSON.stringify({items:{siege:{name:'Siege',added:1,hidden:true,favorite:true,path:file.path}},groups:[{name:'Team',ids:['siege','siege']},{name:'<bad>',ids:[]}],view:{layout:'List'}}))
 assert.deepEqual(p.groups,[{name:'Team',ids:['siege']}])
 assert.ok(p.items.siege.favorite&&p.items.siege.hidden)
 assert.ok(!JSON.stringify(p).includes('exe'))
 assert.deepEqual(readPrefs(JSON.stringify(p)),p)
 p.groups=[]
 assert.equal(library(c,[],p,readDevice(null),[],[])[0].id,'siege')
})
test('Library · ambiguous Studio events withheld, explicit association preserved',()=>{
 const verified={eventSource:'game-adapter',verification:'provider-verified',recordingSessionId:'session'}
 const d=readDevice(null),f={id:'record',captureSessionId:'session',eventMarkers:[{gameId:'cs2',eventSource:'test',verification:'simulated'}]}
 assert.equal(mediaGame(f,d),undefined)
 f.eventMarkers.push({...verified,gameId:'cs2'})
 assert.equal(mediaGame(f,d),'cs2')
 f.eventMarkers.push({...verified,gameId:'siege'})
 assert.equal(mediaGame(f,d),undefined)
 d.media.record='cs2'
 assert.equal(mediaGame(f,d),'cs2')
})
test('Library · synthetic selected roots, distinct candidates, pause, cancellation and lock cleanup',async t=>{
 await mkdir('build',{recursive:true})
 const root=await mkdtemp(resolve(tmpdir(),'apx-lib-check-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 for(const name of ['One','Two']){
  await mkdir(join(root,name))
  for(const file of ['UnityPlayer.dll','Example.exe'])await writeFile(join(root,name,file),'fixture')
 }
 const s=new RigGameDiscovery()
 const task=s.deepScan(windows(root),p=>{if(p.paused)s.cancelDeepScan()},{shouldPause:()=>true})
 await assert.rejects(s.quickScan())
 assert.deepEqual(await task,[])
 assert.equal(s.scanning,false)
 const hits=await s.deepScan(windows(root))
 assert.equal(hits.length,2);assert.notEqual(hits[0].id,hits[1].id)
 assert.ok(hits.every(g=>g.requiresConfirmation))
 assert.equal(s.scanning,false)
})
test('Library · missing and moved files never inherit present status',()=>{
 const d=readDevice(null)
 d.verified[locationKey(profile)]=Date.now()
 assert.equal(installationState(profile,d),'previous')
 assert.equal(installationState(profile,d,{[profile.id]:false}),'missing')
 assert.equal(installationState({...profile,primaryExecutablePath:'D:\\New.exe'},d),'unknown')
})
test('Library · synthetic Steam metadata validates manifest, folder and app id',async t=>{
 const root=await mkdtemp(resolve(tmpdir(),'apx-lib-steam-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const apps=join(root,'Steam','steamapps')
 await mkdir(join(apps,'common','Example'),{recursive:true})
 for(const id of [730,731])await writeFile(join(apps,'appmanifest_'+id+'.acf'),'"appid" "730" "name" "Example" "installdir" "Example"')
 const r=await new RigGameDiscovery().quickScan('win32',{ProgramFiles:windows(root)},['steam'])
 assert.equal(r.games.length,1)
 assert.equal(r.games[0].installVerified,true)
 assert.equal(identify(c,r.games[0].name,r.games[0].launchers),'cs2')
})
