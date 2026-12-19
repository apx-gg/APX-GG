import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {plain} from '../src/library/profiles.ts'
import {request,preferred,steamUri,adapter,directSteamPlay} from '../src/library/launch.ts'
import {locationKey} from '../src/library/registry.ts'
import {GameLaunch,evidence} from '../electron/GameLaunch.ts'
import {gamePath,steamMatch} from '../electron/gameAdapters.ts'
test('Play opens only the matching Steam game directly, without automation',()=>{
 const uri=steamUri('730')
 assert.equal(directSteamPlay(p,plain,uri),true)
 for(const value of [undefined,null,steamUri('714010'),uri+'?args'])assert.equal(directSteamPlay(p,plain,value),false)
 assert.equal(directSteamPlay({...p,launcherAssociations:[]},plain,uri),false)
 for(const patch of [{monitor:true},{capture:'Native session'},{capture:'Check Studio'},{quiet:'dnd'},{mode:'Gaming Priority'}])
  assert.equal(directSteamPlay(p,{...plain,...patch},uri),false)
})
const p={id:'game-1',name:'Example',primaryExecutablePath:'D:\\Games\\Example\\Game.exe',executableNames:['Game'],installationDirectory:'D:\\Games\\Example',launcherAssociations:[{launcher:'steam',id:'730'}]}
const command={action:'play',profile:p.id,installation:locationKey(p)}
const processRow={pid:1,name:'Game',startedAt:'2026-01-01T00:00:00Z',executablePath:p.primaryExecutablePath}
function setup(t,overrides={}){
 let now=Date.parse('2026-01-01T00:01:00Z'),invoke=0,listener,watched=false,rows=[]
 const states=[]
 const snapshot=()=>({available:true,stale:false,sampledAt:now,fullIdentity:true,processes:rows})
 const service=new GameLaunch({now:()=>now,visible:()=>true,
  monitor:{snapshot,setActive:(value,id)=>{assert.equal(id,'library');watched=value},subscribe:f=>{listener=f;return ()=>listener=null}},
  publish:history=>states.push(history[0].state),
  openSteam:async()=>{},validate:async()=>({file:'client',uri:steamUri('730'),hash:''}),
  confirm:async()=>true,invoke:async()=>{invoke++},...overrides})
 service.configure([p])
 t.after(()=>service.dispose())
 return {service,states,play:()=>service.handle(command),count:()=>invoke,watching:()=>watched&&!!listener,
  sample:r=>{now+=1500;rows=r;listener(snapshot())},advance:ms=>{now+=ms;service.tick()},snapshot}
}
test('Launch · strict IPC and protocol grammar reject command text, URLs and extra keys',async()=>{
 for(const value of ['0','-1','730/','730?run','730&calc','1%20','4294967295','steam://run/730',123,'2\n'])assert.equal(steamUri(value),null)
 assert.equal(steamUri('730'),'steam://run/730')
 for(const msg of [null,{...command,file:'C:\\bad.exe'},{...command,uri:'https://example.org'},{...command,args:[]},{...command,profile:'..\\file'},{action:'open'},[command]])assert.throws(()=>request(msg))
 const main=await readFile('electron/main.ts','utf8')
 assert.match(main,/ipcMain.handle\('library:request',[\s\S]{1,50}requireMain\(event\)/)
 assert.match(main,/event.senderFrame === event.sender.mainFrame/)
})
test('Launch · registration, mechanisms, unique manifests and missing preferred installation',()=>{
 const g={id:'steam-730',installVerified:true,installPath:p.installationDirectory,source:'launcher-manifest'}
 assert.equal(adapter(p),'steam')
 assert.equal(adapter({...p,launcherAssociations:[]}),'standalone')
 for(const launcher of ['epic','ea','ubisoft','riot','xbox','gog','battlenet'])assert.equal(adapter({...p,launcherAssociations:[{launcher,id:'730'}]}),'unavailable')
 assert.equal(steamMatch(p,[g]),'steam://run/730')
 for(const list of [[],[g,{...g,installPath:'C:\\Other'}],[{...g,installVerified:false}]])assert.throws(()=>steamMatch(p,list))
 const second={...p,id:'second'}
 assert.equal(preferred([p,second]),undefined)
 assert.equal(preferred([p,second],locationKey(second)),second)
 assert.equal(preferred([p],locationKey(second)),undefined)
})
test('Launch · standalone confinement and blocked interpreters',()=>{
 assert.ok(gamePath(p.primaryExecutablePath,p.installationDirectory))
 for(const file of ['..\\game.exe','Game.ps1','cmd.exe','steam.exe','setup.exe','Game.exe:bad.exe','Game.exe --flag','app.bat'])assert.equal(gamePath(p.installationDirectory+'\\'+file,p.installationDirectory),false)
 assert.equal(gamePath('D:\\Games\\Example2\\Game.exe',p.installationDirectory),false)
})
test('Launch · pending, invocation, evidence, multiple processes, exit and no protected workload changes',async t=>{
 const f=setup(t)
 const first=f.play()
 await assert.rejects(f.play())
 await first
 assert.deepEqual(f.states,['Validating','Launch requested','Launcher starting','Awaiting game'])
 assert.equal(f.count(),1)
 assert.equal(f.service.snapshot()[0].started,null)
 f.sample([{...processRow,name:'steam',executablePath:'D:\\Steam\\Steam.exe'}])
 assert.equal(f.states.at(-1),'Awaiting game')
 const row={...processRow,startedAt:'2026-01-01T00:01:01Z'}
 f.sample([row,{...row,pid:2}]);f.sample([row]);f.sample([])
 assert.equal(f.states.at(-1),'Running')
 f.sample([])
 assert.equal(f.states.at(-1),'Exited')
 assert.ok(f.service.snapshot()[0].exited>f.service.snapshot()[0].started)
 assert.ok(!JSON.stringify(f.service.snapshot()).includes('Game.exe'))
 f.advance(3000);assert.equal(f.watching(),false)
})
test('Launch · known external game blocks a second start, ambiguous or partial snapshots withheld',async t=>{
 const f=setup(t)
 f.sample([processRow])
 await f.play()
 assert.equal(f.states.at(-1),'Already running');assert.equal(f.count(),0)
 assert.equal(evidence(p,f.snapshot(),[p,{...p,id:'two'}]),'unknown')
 assert.equal(evidence(p,{...f.snapshot(),fullIdentity:false},[p]),'unknown')
 assert.equal(evidence(p,{...f.snapshot(),truncated:true},[p]),'unknown')
 const external=setup(t)
 await external.service.handle({action:'status'})
 external.sample([processRow])
 assert.equal(external.service.snapshot()[0].requested,null)
 assert.equal(external.states.at(-1),'Running')
})
test('Launch · timeout, interruption, resource cleanup and refusal with missing registration',async t=>{
 const f=setup(t)
 await assert.rejects(f.service.handle({...command,profile:'fake'}))
 await f.play()
 const restored=setup(t)
 restored.service.restore(f.service.snapshot())
 assert.equal(restored.service.snapshot()[0].state,'Status unknown')
 f.advance(91000)
 assert.equal(f.states.at(-1),'Timed out');assert.equal(f.watching(),false)
})
test('Launch · confirmation refusal, file replacement, access failure and background denial',async t=>{
 let i=0
 for(const ports of [{confirm:async()=>false},{validate:async()=>({file:'game',hash:String(i++)})},{validate:async()=>{throw Object.assign(Error(),{code:'ENOENT'})}}]){
  const f=setup(t,ports);await f.play();assert.equal(f.count(),0)
  assert.ok(['Unavailable','Cancelled'].includes(f.states.at(-1)))
 }
 const blocked=setup(t,{visible:()=>false})
 await assert.rejects(blocked.play())
 assert.equal(blocked.count(),0)
})
test('Launch · cancel during validation and throttle repeats',async t=>{
 const f=setup(t)
 const first=f.play()
 await f.service.handle({...command,action:'cancel'})
 await first
 assert.equal(f.count(),0);assert.equal(f.states.at(-1),'Cancelled')
 await assert.rejects(f.play())
 assert.equal(f.watching(),false)
})
test('Launch · client-only action restricted to registered Steam installations and rate limited',async t=>{
 let opened=0
 const f=setup(t,{openSteam:async()=>{opened++}})
 const client={...command,action:'client'}
 await f.service.handle(client)
 await assert.rejects(f.service.handle(client))
 assert.equal(opened,1)
 assert.equal(f.count(),0)
 f.service.configure([{...p,launcherAssociations:[]}])
 f.advance(5000)
 await assert.rejects(f.service.handle(client))
 assert.equal(opened,1)
})

test('Session tracking · passive tracking can be stopped without launch or authorization',async t=>{
 const f=controlled(t)
 f.service.track(true)
 f.sample([processRow])
 assert.equal(f.service.snapshot()[0].session.stage,'Active session')
 assert.equal(f.count(),0)
 f.service.track(false)
 assert.equal(f.watching(),false)
 assert.equal(f.service.snapshot()[0].state,'Status unknown')
})
test('Session tracking · disabling passive tracking preserves approved workload until verified exit',async t=>{
 const f=controlled(t)
 f.service.track(true)
 await f.service.handle({...command,options:{...plain,monitor:true}})
 f.sample([{...processRow,startedAt:'2026-01-01T00:01:01Z'}])
 assert.equal(f.values.monitor,'true')
 f.service.track(false)
 assert.equal(f.values.monitor,'true')
 f.sample([]);f.sample([])
 assert.equal(f.values.monitor,'false')
 assert.equal(f.service.snapshot()[0].session.changes[0].outcome,'released')
})
test('Library retains long games only while the registered identity is confirmed',async t=>{
 const f=controlled(t)
 await f.service.handle({action:'status'})
 f.sample([processRow])
 f.advance(4*3600000-5000)
 f.sample([processRow])
 f.advance(6000)
 assert.equal(f.service.snapshot()[0].state,'Running')
 f.sample([]);f.sample([])
 assert.equal(f.service.snapshot()[0].state,'Exited')
})
const options={monitor:true,quiet:true,mode:'Balanced',capture:'Off'}
function controlled(t,extra={}){
 const values={monitor:'false',quiet:'false',mode:'Unchanged'},journal=[]
 const controls={read:key=>values[key],set:(key,value)=>values[key]=value,journal:rows=>journal.push(rows)}
 return {...setup(t,{controls,...extra}),values,journal}
}
test('Orchestration · profile consent, exact process, journal before action, two-sample exit',async t=>{
 const {service,values,sample,journal}=controlled(t)
 const [a]=await service.handle({...command,options})
 assert.equal(a.session.stage,'Awaiting game process')
 assert.equal(values.monitor,'false')
 sample([{...processRow,startedAt:'2026-01-01T00:01:01Z'}])
 assert.equal(service.snapshot()[0].session.stage,'Active session')
 assert.equal(values.monitor,'true')
 assert.equal(journal[0][0].session.changes[0].verified,undefined)
 sample([])
 assert.equal(values.monitor,'true')
 sample([])
 assert.equal(values.monitor,'false')
 assert.equal(service.snapshot()[0].session.stage,'Completed')
})
test('Orchestration · declined confirmation, startup timeout and prior processes grant nothing',async t=>{
 const denied=controlled(t,{confirm:async()=>false})
 await denied.service.handle({...command,options})
 assert.equal(denied.count(),0)
 assert.equal(denied.values.quiet,'false')
 const old=controlled(t)
 await old.service.handle({...command,options})
 old.sample([processRow])
 assert.equal(old.values.monitor,'false')
 const late=controlled(t)
 await late.service.handle({...command,options})
 late.advance(91000)
 assert.equal(late.service.snapshot()[0].session.stage,'Failed')
 assert.equal(late.values.monitor,'false')
})
test('Orchestration · external activation requires exact live session, confirmation and matching executable',async t=>{
 let allow=false
 const {service,sample,advance,values}=controlled(t,{confirmSession:async()=>allow})
 await service.handle({action:'status'})
 sample([processRow])
 const sessionId=service.snapshot()[0].session.id
 assert.equal(values.mode,'Unchanged')
 const activate={...command,action:'activate',sessionId,options}
 await assert.rejects(service.handle({...activate,sessionId:crypto.randomUUID()}))
 await service.handle(activate)
 assert.equal(values.mode,'Unchanged')
 advance(1200);allow=true
 await service.handle(activate)
 assert.equal(values.mode,'Balanced')
 advance(1200)
 await service.handle({...command,action:'release',sessionId})
 assert.equal(values.mode,'Unchanged')
})
test('Orchestration · restart strips grants, untrusted stop handles and unknown installations',async t=>{
 const {service,values}=controlled(t)
 const interrupted={...command,state:'Running',requested:null,started:null,exited:null,observed:1,
  session:{id:crypto.randomUUID(),approved:1,capture:{id:'manual',status:'Recording'},changes:[{key:'power'}]}}
 service.restore([interrupted,{...interrupted,installation:'invalid'}])
 const rows=service.snapshot()
 assert.equal(rows.length,1)
 assert.equal(rows[0].session.stage,'Recovery required')
 assert.equal(rows[0].session.capture,undefined)
 assert.equal(rows[0].session.approved,undefined)
 assert.equal(values.mode,'Unchanged')
})
test('Orchestration · revocation after dispatch cancels queued automation',async t=>{
 let version=1
 const f=controlled(t,{revision:()=>version})
 await f.service.handle({...command,options})
 version++
 f.sample([{...processRow,startedAt:'2026-01-01T00:01:01Z'}])
 assert.equal(f.values.monitor,'false')
 assert.equal(f.service.snapshot()[0].state,'Running')
 assert.equal(f.count(),1)
})
test('Orchestration · replacement process at the same location cannot inherit ownership',async t=>{
 const f=controlled(t)
 await f.service.handle({...command,options})
 f.sample([{...processRow,startedAt:'2026-01-01T00:01:01Z'}])
 assert.equal(f.values.monitor,'true')
 f.sample([{...processRow,pid:3,startedAt:'2026-01-01T00:01:02Z'}])
 assert.equal(f.values.monitor,'false')
 assert.equal(f.service.snapshot()[0].requested,null)
})
test('Orchestration · emergency release retains gameplay and blocks later automation',async t=>{
 let disabled=false
 const f=controlled(t,{disabled:()=>disabled,manage:async stop=>{disabled=true;stop()}})
 await f.service.handle({...command,options})
 f.sample([{...processRow,startedAt:'2026-01-01T00:01:01Z'}])
 assert.equal(f.values.monitor,'true')
 await f.service.handle({action:'permissions'})
 assert.equal(f.values.monitor,'false')
 assert.equal(f.service.snapshot()[0].state,'Running')
 f.sample([]);f.sample([])
 await f.service.handle({...command,options})
 f.sample([{...processRow,startedAt:'2026-01-01T00:01:05Z'}])
 assert.equal(f.count(),2)
 assert.equal(f.values.monitor,'false')
})
test('Orchestration · unavailable permission store cannot block normal Play',async t=>{
 const f=controlled(t,{approve:async()=>{throw Error('unavailable')}})
 await f.service.handle({...command,options})
 f.sample([{...processRow,startedAt:'2026-01-01T00:01:01Z'}])
 assert.equal(f.values.monitor,'false')
 assert.equal(f.count(),1)
})
