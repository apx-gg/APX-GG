import {mkdtemp,writeFile,mkdir,readFile,copyFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {build} from 'esbuild'
import electron from 'electron'
await mkdir('build/rig-validation',{recursive:true})
const measure=process.argv.includes('--resources')
const capture=process.argv.includes('--screenshots')||measure
const dir=await mkdtemp(resolve('build/rig-validation/library-'))
await build({bundle:true,jsx:'automatic',loader:{'.jpg':'dataurl'},define:{'import.meta.env':'{}','import.meta.env.DEV':'true'},outfile:join(dir,'ui.js'),
 plugins:[{name:'isolated',setup(b){
 b.onResolve({filter:/\/(AuthContext|social|desktop|teams|communities|directMessages|supabase)\.ts(x)?$/},a=>({path:a.path,namespace:'stub'}))
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`
 export const loadTeams=async()=>[],listCommunities=async()=>[],loadDirectConversations=async()=>[],supabase={rpc:()=>({abortSignal:()=>({throwOnError:async()=>({data:[]})})})}
 export const useAuth=()=>({user:{id:'a'}}),loadProfileGames=async()=>[],loadSocialOverview=async()=>({friends:[],blocked:[]})
 export const fixtureProfiles=profiles=>settings.rigGameProfiles=profiles
 let settings={rigGameProfiles:[],rigGameDiscovery:{automaticQuickScan:false,enabledLaunchers:['steam','epic']}}
 export const desktopBridge={isAvailable:true,studio:{onGamingHistory:()=>()=>{},sessionPreferences:async()=>window.fixtureSessions.prefs,gamingHistory:async cmd=>{
 const state=window.fixtureSessions??={prefs:{tracking:false,media:false,performance:false,notify:false,days:90},rows:[
 {id:'fixture-session',name:'Fixture game',game:'fixture',installation:'fixture-install',source:'External',start:Date.now()-60000,end:Date.now(),launch:'Play Only',note:'',state:'Completed',events:[],omit:[],favorite:false}]}
 if(cmd.action==='privacy')state.prefs=cmd.prefs
 if(cmd.action==='edit')Object.assign(state.rows[0],cmd)
 return structuredClone(state)
 },receipts:async()=>({items:[]}),getRigOptimizationMemory:async()=>({records:[]}),getSnapshot:async()=>{window.mediaLoads=(window.mediaLoads||0)+1;return {recordings:[]}},onGameActivity:()=>()=>{},launchGame:async cmd=>{if(cmd.action==='permissions')window.permissionReview=true;if(cmd.action==='play'){window.played=cmd.profile;return [{...cmd,state:'Awaiting game'}]}return []},getRig:async()=>({settings,workloads:[]}),updateSettings:async s=>settings={...settings,...s},onDiscoveryBatch:cb=>{window.batch=cb;return ()=>window.batch=null},onDiscoveryHint:()=>()=>window.hintClean=true,discoverySettings:async()=>settings.rigGameDiscovery,onRigGameScanProgress:()=>()=>window.cleaned=true,
 pickRigGameExecutables:async()=>[{name:'Test',path:'C:\\\\Games\\\\Test.exe'}],getRigInstalledGames:async provider=>{
 if(window.fixtureWaiting)await new Promise(()=>{})
 if(window.fixtureEmpty||window.fixtureActive)return {registered:Object.fromEntries(settings.rigGameProfiles.map(p=>[p.id,true])),games:[],adapters:[]}
 if(!provider)return {registered:{},games:[],adapters:[]}
 window.providers=(window.providers||[]).concat(provider)
 if(provider==='epic')await new Promise(r=>window.resumeDiscovery=r)
 const game={id:'steam-730',installationId:'fixture',launcher:'steam',launchers:[{launcher:'steam',id:'730'}],name:'Counter-Strike 2',installVerified:true,confidence:'verified',source:'launcher-manifest',executableCandidates:[]}
 return {registered:{},games:provider==='steam'?[game]:[{...game,launcher:'epic',name:'Uncertain',confidence:'medium',installationId:'pending'}],adapters:[]}
 }}}`}))
 }}],stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {MemoryRouter} from 'react-router-dom'
 import {fixtureProfiles} from '../platform/desktop.ts'
 import {catalog} from './src/library/shared.ts'
 import {key,locationKey} from './src/library/registry.ts'
 import {Workspace} from './src/pages/LibraryPage.tsx'
 import {publishWorkspaceActivity} from './src/layout/workspaceActivity.ts'
 import {DiscoveryLifecycle,DiscoveryPrompt,refreshDiscovery,consent} from './src/library/AutomaticDiscovery.tsx'
 const root=createRoot(document.querySelector('#root')),wait=()=>new Promise(r=>setTimeout(r,90))
 const render=id=>root.render(<MemoryRouter><Workspace key={id} uid={id}/></MemoryRouter>)
 const check=(v,m)=>{if(!v)throw Error(m)}
 const find=name=>document.querySelector('[aria-label="'+name+'"]')||[...document.querySelectorAll('button')].find(b=>b.textContent===name)
 const until=async (ready,label)=>{
  for(let i=0;i<25;i++){if(ready())return;await wait()}
  throw Error(label+' timed out '+document.body.innerText.slice(0,320))
 }
 const click=async n=>{
  await until(()=>find(n),'control '+n)
  find(n).click()
  if(n==='Open Game Hub')await until(()=>find('Game Hub'),'Hub navigation')
  await wait()
 }
 async function run(){
 render('a');await wait()
 await click('Sessions')
 await until(()=>document.body.innerText.includes('Track games on this PC'),'private sessions')
 check(find('Private session note')&&!window.played&&!window.mediaLoads,'recap with no playback or unsolicited media read')
 await click('☆ Favorite session')
 check(find('★ Favorited')&&window.fixtureSessions.rows[0].favorite,'session favorite')
 const note=find('Private session note')
 note.value='fixture note';note.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));await wait()
 check(window.fixtureSessions.rows[0].note==='fixture note','private note persisted')
 window.fixtureSessions.rows=[]
 await click('Close')
 await click('Manage')
 const select=find('Catalog game');select.value='cs2';select.dispatchEvent(new Event('change',{bubbles:true}));await wait()
 await click('Close')
 await click('Favorite Counter-Strike 2')
 await click('List view')
 await click('Customize')
 const visibility=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Show featured banner')).querySelector('input')
 visibility.click();await wait()
 check(!document.querySelector('.gl-banner'),'hide featured')
 visibility.click();await wait();await click('Close')
 check(document.querySelector('.gl-banner')&&document.querySelector('.gl[data-layout=List]'),'restore banner and list')
 await click('Collections')
 const input=find('Collection name')
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Practice')
 input.dispatchEvent(new Event('input',{bubbles:true}));await wait()
 await click('Create collection');await click('Add Counter-Strike 2')
 await click('Delete collection');await click('Close')
 render('b');await wait()
 check(!find('Favorite Counter-Strike 2'),'owner isolation')
 render('a');await wait()
 check(find('Favorite Counter-Strike 2').getAttribute('aria-pressed')==='true'&&find('Grid view'),'restore')
 document.title='sample board';await wait()
 await click('Open Game Hub')
 check(find('Play Counter-Strike 2')&&!window.mediaLoads,'hub and lazy sources')
 for(const tab of ['Performance','Intel','Social','Improvement','Sessions','Studio','Settings','Overview']){
  const button=()=>[...find('Game Hub').querySelectorAll('button')].find(x=>x.textContent===tab)
  await until(button,tab+' button')
  button().click()
  await until(()=>button()?.getAttribute('aria-current')==='page',tab+' navigation')
  await wait()
  check(button().getAttribute('aria-current')==='page',tab)
 }
 check(window.mediaLoads===1,'one media load')
 await click('Settings')
 const profile=find('Launch profile name')
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(profile,'Scrims')
 profile.dispatchEvent(new Event('input',{bubbles:true}));await wait()
 await click('Inspect, revoke or disable automation')
 check(window.permissionReview&&!window.played,'permission review without play')
 const notifications=find('Launch notifications')
 notifications.value='dnd';notifications.dispatchEvent(new Event('change',{bubbles:true}));await wait()
 check(document.body.innerText.includes('Show deferred count'),'notification exceptions')
 await click('Save and prefer')
 check(find('Edit launch profile').selectedOptions[0].textContent.includes('Scrims'),'save launch profile')
 await click('Duplicate')
 check(find('Launch notifications').value==='dnd','notification policy retained')
 check(find('Launch profile name').value==='Scrims copy','duplicate profile')
 await click('Delete profile')
 check(find('Edit launch profile').options.length===2,'remove profile')
 await click('Casual');await click('Overview')
 check(document.body.innerText.includes('Game Hub · Casual'),'presentation')
 document.title='sample hub';await wait()
 await click('← Game Library')
 await click('Open Game Hub')
 check(document.body.innerText.includes('Game Hub · Casual'),'hub preference restore')
 await click('← Game Library')
 await click('Manage');await click('Choose executable');await click('Confirm identity and register in My Rig')
 check(find('Favorite Test'),'manual registration')
 await click('Scan for Games');await click('Close')
 check(!document.body.innerText.includes('Test.exe'),'default library hides technical paths')
 await click('Options for Test');await click('Manage installations')
 check(document.body.innerText.includes('Test.exe'),'installation details')
 await click('Preview')
 check(document.body.innerText.includes('Only this launch'),'profile preview')
 await click('Cancel');await click('Close')
 await click('Play Test')
 check(window.played&&find('Launching… Test')?.disabled,'pending launch')
 root.render(<MemoryRouter><DiscoveryLifecycle/><DiscoveryPrompt/><Workspace key="fresh" uid="fresh"/></MemoryRouter>)
 await until(()=>find('Allow automatic discovery'),'onboarding consent')
 check(!window.providers&&!find('Choose executable'),'private before consent')
 await click('Enable recaps')
 check(window.fixtureSessions.prefs.notify&&!window.fixtureSessions.prefs.tracking&&!window.providers,'recap independent')
 await click('Enable tracking')
 check(window.fixtureSessions.prefs.tracking&&!window.fixtureSessions.prefs.media&&!window.fixtureSessions.prefs.performance&&!window.providers,'tracking independent')
 await click('Decline discovery')
 check(!window.providers&&!find('Allow automatic discovery'),'decline respected')
 await click('Manage')
 const toggle=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Automatically find installed games'))
 publishWorkspaceActivity('fixture',{label:'Protected workload'})
 toggle.querySelector('input').click()
 await wait()
 check(!window.providers,'discovery paused under protection')
 publishWorkspaceActivity('fixture',null)
 await until(()=>window.resumeDiscovery&&find('Favorite Counter-Strike 2'),'progressive listing')
 check(!find('Favorite Uncertain'),'no speculative listings')
 window.resumeDiscovery()
 await until(()=>find('1 to review'),'review queue')
 check(window.providers.join(',')==='steam,epic'&&!find('Favorite Uncertain'),'single discovery cycle')
 await consent(false)
 root.unmount();check(window.cleaned&&window.hintClean&&!window.batch,'cleanup')
 document.title='PASS library interactions'
 }
 if(${capture}){
  window.fixture=async phase=>{
   const uid='preview'+phase
   const profiles=phase==='library'||phase==='fallback'?(phase==='fallback'?[{id:'aimlabs',name:'Aimlabs',steam:'714010'}]:catalog.filter(g=>g.coverImage)).map((g,i)=>({
    libraryGameId:g.id,id:'game-'+i,name:g.name,primaryExecutablePath:'C:'+String.fromCharCode(92)+'Games'+String.fromCharCode(92)+g.id+String.fromCharCode(92)+'game.exe',installationDirectory:'C:'+String.fromCharCode(92)+'Games'+String.fromCharCode(92)+g.id,
    launcherAssociations:[{launcher:'steam',id:g.steam||String(100+i)}],executableNames:['game']})):[]
   window.fixtureActive=true;fixtureProfiles(profiles)
   localStorage.setItem(key(uid,true),JSON.stringify({verified:Object.fromEntries(profiles.map(p=>[locationKey(p),Date.now()]))}))
   localStorage.setItem(key(uid),JSON.stringify({items:phase==='library'?{cs2:{name:'Counter-Strike 2',added:1,favorite:true}}:{},view:{featured:'siege'}}))
   root.render(<MemoryRouter key={uid}><DiscoveryLifecycle/><Workspace uid={uid}/></MemoryRouter>)
   await wait()
   if(phase==='empty'){window.fixtureEmpty=true;await consent(true)}
   if(phase==='loading'){window.fixtureWaiting=true;void consent(true)}
   if(profiles.length)await consent(true)
   await wait()
  }
  window.hit=click
  window.recheck=()=>refreshDiscovery(true)
  document.title='ready to capture'
 }else run().catch(e=>document.title='FAIL '+e.message)
 `}})
if(capture){
 const css=(await readFile('dist/index.html','utf8')).match(/href="\/(assets\/[^"]+\.css)"/)?.[1]
 if(!css)throw Error('Build frontend before capturing')
 await copyFile(join('dist',css),join(dir,'library.css'))
}
await writeFile(join(dir,'index.html'),(capture?'<link rel="stylesheet" href="library.css"><style>body{background:#0b0b0d;color:white;padding:24px}#root{max-width:2080px;margin:auto}</style>':'')+'<div id="root"></div><script src="ui.js"></script>')
await writeFile(join(dir,'main.cjs'),`
const {app,BrowserWindow}=require('electron')
app.commandLine.appendSwitch('force-device-scale-factor','1')
const startTime=performance.now()
app.setPath('userData',require('path').join(__dirname,'profile'))
app.whenReady().then(()=>{
 const w=new BrowserWindow({show:false,frame:false,webPreferences:{backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}})
 w.webContents.on('console-message',d=>{if(d.level==='error')console.error(d.message)})
 w.webContents.session.webRequest.onBeforeRequest((r,cb)=>cb({cancel:/^https?:/.test(r.url)}))
 app.getAppMetrics()
 w.on('page-title-updated',(_,t)=>{
 if(t==='ready to capture')require(${JSON.stringify(resolve(measure?'scripts/library-resources.cjs':'scripts/library-captures.cjs'))})(w,app,startTime).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
  if(t.startsWith('sample ')){
   const m=app.getAppMetrics()
   console.log(t,{processes:m.length,workingSetMiB:m.reduce((sum,r)=>sum+r.memory.workingSetSize,0)/1024,cpu:m.some(r=>!(r.cpu.percentCPUUsage>=0))?null:m.reduce((sum,r)=>sum+r.cpu.percentCPUUsage,0)})
  }
  if(/^(FAIL|PASS)/.test(t)){console.log(t);app.exit(t.startsWith('PASS')?0:1)}})
 w.loadFile(require('path').join(__dirname,'index.html'))
 setTimeout(()=>app.exit(2),45000)
})`)
const r=spawnSync(electron,[...process.platform==='linux'&&!process.env.DISPLAY?['--ozone-platform=headless','--disable-gpu']:[],join(dir,'main.cjs')],{stdio:'inherit',timeout:52000})
if(r.status!==0)throw Error('Library UI validation failed')
