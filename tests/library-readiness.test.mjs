import {GamingHistory} from '../electron/GamingHistory.ts'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {GameLaunch} from '../electron/GameLaunch.ts'
import {steamMatch} from '../electron/gameAdapters.ts'
import {additions,permitted} from '../src/library/discovery.ts'
import {directSteamPlay,preferred} from '../src/library/launch.ts'
import {locationKey,library,readDevice,readPrefs} from '../src/library/registry.ts'
import {parseSteamAppManifest,parseSteamLibraryFolders} from '../src/rig/installedGames.ts'
import {defaults,exportRows,ingest,summary} from '../src/library/gaming.ts'
import {DEFAULT_RIG_GAME_DISCOVERY} from '../src/rig/gameDiscoverySettings.ts'

test('Library journey · supported discovery to one-click Steam, confirmed session and recap',async t=>{
 const libraries=parseSteamLibraryFolders('"1" { "path" "D:\\\\SteamLibrary" }','C:\\Steam')
 assert.deepEqual(libraries,['C:\\Steam','D:\\SteamLibrary'])
 const dir=libraries[1]+'\\steamapps\\common\\Aim Lab'
 const game={...parseSteamAppManifest('"appid" "714010" "name" "Aimlabs"',dir),installVerified:true,confidence:'verified',
  executableCandidates:[{name:'AimLab_tb',path:dir+'\\AimLab_tb.exe',certainty:'user-review'}]}
 const consent={...DEFAULT_RIG_GAME_DISCOVERY,automaticQuickScan:true}
 assert.ok(permitted(game,consent))
 const profiles=additions([game],[],{})
 const [tile]=library([],profiles,readPrefs(null),readDevice(null),[],[])
 const p=preferred(tile.profiles)
 assert.equal(p.libraryGameId,tile.id)
 const store={prefs:{...defaults,tracking:true},rows:[]}
 let fn,invocations=0,watch=false,clock=Date.now(),processes=[]
 const snapshot=()=>({available:true,stale:false,sampledAt:clock,fullIdentity:true,processes})
 const service=new GameLaunch({now:()=>clock,visible:()=>true,
  monitor:{snapshot,subscribe:f=>{fn=f;return ()=>fn=null},setActive:on=>watch=on},
  controls:{read:()=>'',journal(){},set(){assert.fail('No automation')}},
  validate:async profile=>({uri:steamMatch(profile,[game]),file:'fixture',hash:''}),
  confirm:async(profile,plan,actions)=>directSteamPlay(profile,actions,plan.uri),
  invoke:async()=>{invocations++},publish:rows=>{for(const a of rows)ingest(store,a,tile.id,tile.name,0)}})
 t.after(()=>service.dispose())
 service.configure(profiles);service.track(true)
 const play={action:'play',profile:p.id,installation:locationKey(p)}
 await service.handle(play)
 assert.equal(invocations,1)
 const sample=rows=>{clock+=1500;processes=rows;fn(snapshot())}
 sample([{pid:1,name:'steam',executablePath:'C:\\Steam\\steam.exe'}])
 assert.equal(store.rows.length,0)
 const gameProcess={pid:2,name:'AimLab_tb',executablePath:p.primaryExecutablePath,startedAt:new Date(clock).toISOString()}
 sample([gameProcess]);sample([gameProcess])
 assert.equal(store.rows.length,1)
 assert.equal(store.rows[0].source,'APX')
 sample([]);sample([])
 assert.equal(summary(store.rows).count,1)
 assert.equal(store.rows[0].game,tile.id)
 service.track(false);assert.equal(watch,false)
})
test('Invalid journal dates cannot authorize tracking or overwrite the original',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'apx-dates-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'history.json')
 for(const end of [1,Number.MAX_SAFE_INTEGER,'bad',undefined]){
  const row={game:'game',name:'Game',id:'row',installation:'install',start:2,end,state:'Completed',launch:'Play Only',profile:'profile',note:'',events:[],omit:[]}
  const raw=JSON.stringify({prefs:{...defaults,tracking:true},rows:[row]})
  writeFileSync(file,raw)
  const journal=new GamingHistory(file)
  assert.equal(journal.tracking,false)
  assert.throws(()=>journal.preferences(),/Unreadable/)
  await assert.rejects(journal.command({action:'list'}),/Session history/)
  assert.equal(readFileSync(file,'utf8'),raw)
 }
})
test('Private export omits device bindings, free text by default and unlinked evidence',()=>{
 const r={game:'private',name:'Game',installation:'install-secret',start:1,end:101,state:'Completed',launch:'Play Only',profile:'secret',capture:'private-id',note:'private note C:\\Users\\person\\clip.mp4',events:[{at:10,text:'Studio recording started'}],omit:['media']}
 const text=JSON.stringify(exportRows([r]))
 assert.doesNotMatch(text,/note|secret|private|Studio|capture|Users/)
 assert.equal(exportRows([r],true)[0].note,'private note [private path]')
 assert.equal(exportRows([r])[0].durationMs,100)
})
