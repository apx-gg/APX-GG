import {mkdtemp,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {build} from 'esbuild'
import electron from 'electron'
await mkdir('build/rig-validation',{recursive:true})
const dir=await mkdtemp(resolve('build/rig-validation/library-'))
await build({bundle:true,jsx:'automatic',loader:{'.jpg':'dataurl'},define:{'import.meta.env':'{}','import.meta.env.DEV':'true'},outfile:join(dir,'ui.js'),
 plugins:[{name:'isolated',setup(b){
 b.onResolve({filter:/\/(AuthContext|social|desktop|teams|communities|directMessages|supabase)\.ts(x)?$/},a=>({path:a.path,namespace:'stub'}))
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`
 export const loadTeams=async()=>[],listCommunities=async()=>[],loadDirectConversations=async()=>[],supabase={rpc:()=>({abortSignal:()=>({throwOnError:async()=>({data:[]})})})}
 export const useAuth=()=>({user:{id:'a'}}),loadProfileGames=async()=>[],loadSocialOverview=async()=>({friends:[],blocked:[]})
 let settings={rigGameProfiles:[],rigGameDiscovery:{automaticQuickScan:false,enabledLaunchers:['steam','epic']}}
 export const desktopBridge={isAvailable:true,studio:{receipts:async()=>({items:[]}),getRigOptimizationMemory:async()=>({records:[]}),getSnapshot:async()=>{window.mediaLoads=(window.mediaLoads||0)+1;return {recordings:[]}},onGameActivity:()=>()=>{},launchGame:async cmd=>{if(cmd.action==='permissions')window.permissionReview=true;if(cmd.action==='play'){window.played=cmd.profile;return [{...cmd,state:'Awaiting game'}]}return []},getRig:async()=>({settings,workloads:[]}),updateSettings:async s=>settings={...settings,...s},onDiscoveryBatch:cb=>{window.batch=cb;return ()=>window.batch=null},onDiscoveryHint:()=>()=>window.hintClean=true,discoverySettings:async()=>settings.rigGameDiscovery,onRigGameScanProgress:()=>()=>window.cleaned=true,
 pickRigGameExecutables:async()=>[{name:'Test',path:'C:\\\\Games\\\\Test.exe'}],getRigInstalledGames:async provider=>{
 if(!provider)return {registered:{},games:[],adapters:[]}
 window.providers=(window.providers||[]).concat(provider)
 if(provider==='epic')await new Promise(r=>window.resumeDiscovery=r)
 const game={id:'steam-730',installationId:'fixture',launcher:'steam',launchers:[{launcher:'steam',id:'730'}],name:'Counter-Strike 2',installVerified:true,confidence:'verified',source:'launcher-manifest',executableCandidates:[]}
 return {registered:{},games:provider==='steam'?[game]:[{...game,launcher:'epic',name:'Uncertain',confidence:'medium',installationId:'pending'}],adapters:[]}
 }}}`}))
 }}],stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {MemoryRouter} from 'react-router-dom'
 import {Workspace} from './src/pages/LibraryPage.tsx'
 import {DiscoveryLifecycle,DiscoveryPrompt,consent} from './src/library/AutomaticDiscovery.tsx'
 const root=createRoot(document.querySelector('#root')),wait=()=>new Promise(r=>setTimeout(r,90))
 const render=id=>root.render(<MemoryRouter><Workspace key={id} uid={id}/></MemoryRouter>)
 const check=(v,m)=>{if(!v)throw Error(m)}
 const find=name=>document.querySelector('[aria-label="'+name+'"]')||[...document.querySelectorAll('button')].find(b=>b.textContent===name)
 const until=async (ready,label)=>{
  for(let i=0;i<25;i++){if(ready())return;await wait()}
  throw Error(label+' timed out')
 }
 const click=async n=>{
  await until(()=>find(n),'control '+n)
  find(n).click()
  if(n==='Open Game Hub')await until(()=>find('Game Hub'),'Hub navigation')
  await wait()
 }
 async function run(){
 render('a');await wait()
 await click('Manage')
 const select=find('Catalog game');select.value='cs2';select.dispatchEvent(new Event('change',{bubbles:true}));await wait()
 await click('Favorite Counter-Strike 2')
 await click('List view')
 await click('Collections')
 const input=find('Collection name')
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Practice')
 input.dispatchEvent(new Event('input',{bubbles:true}));await wait()
 await click('Create collection');await click('Add Counter-Strike 2')
 await click('Delete collection')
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
 await click('Scan for Games')
 await click('Preview')
 check(document.body.innerText.includes('Only this launch'),'profile preview')
 await click('Cancel')
 await click('Play Test')
 check(window.played&&document.body.innerText.includes('Awaiting game')&&find('Play Test').disabled,'pending launch')
 root.render(<MemoryRouter><DiscoveryLifecycle/><DiscoveryPrompt/><Workspace key="fresh" uid="fresh"/></MemoryRouter>)
 await until(()=>find('Allow automatic discovery'),'onboarding consent')
 check(!window.providers&&!find('Choose executable'),'private before consent')
 await click('No thanks')
 check(!window.providers&&!find('Allow automatic discovery'),'decline respected')
 await click('Manage')
 const toggle=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Automatically find installed games'))
 toggle.querySelector('input').click()
 await until(()=>window.resumeDiscovery&&find('Favorite Counter-Strike 2'),'progressive listing')
 check(!find('Favorite Uncertain'),'no speculative listings')
 window.resumeDiscovery()
 await until(()=>find('1 installation needs review'),'review queue')
 check(window.providers.join(',')==='steam,epic'&&!find('Favorite Uncertain'),'single discovery cycle')
 await consent(false)
 root.unmount();check(window.cleaned&&window.hintClean&&!window.batch,'cleanup')
 document.title='PASS library interactions'
 }
 run().catch(e=>document.title='FAIL '+e.message)
 `}})
await writeFile(join(dir,'index.html'),'<div id="root"></div><script src="ui.js"></script>')
await writeFile(join(dir,'main.cjs'),`
const {app,BrowserWindow}=require('electron')
app.setPath('userData',require('path').join(__dirname,'profile'))
app.whenReady().then(()=>{
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}})
 w.webContents.session.webRequest.onBeforeRequest((r,cb)=>cb({cancel:/^https?:/.test(r.url)}))
 app.getAppMetrics()
 w.on('page-title-updated',(_,t)=>{
  if(t.startsWith('sample ')){
   const m=app.getAppMetrics()
   console.log(t,{processes:m.length,workingSetMiB:m.reduce((sum,r)=>sum+r.memory.workingSetSize,0)/1024,cpu:m.some(r=>!(r.cpu.percentCPUUsage>=0))?null:m.reduce((sum,r)=>sum+r.cpu.percentCPUUsage,0)})
  }
  if(/^(FAIL|PASS)/.test(t)){console.log(t);app.exit(t.startsWith('PASS')?0:1)}})
 w.loadFile(require('path').join(__dirname,'index.html'))
 setTimeout(()=>app.exit(2),15000)
})`)
const r=spawnSync(electron,[...process.platform==='linux'&&!process.env.DISPLAY?['--ozone-platform=headless','--disable-gpu']:[],join(dir,'main.cjs')],{stdio:'inherit',timeout:22000})
if(r.status!==0)throw Error('Library UI validation failed')
