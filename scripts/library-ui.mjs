import {mkdtemp,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {build} from 'esbuild'
import electron from 'electron'
await mkdir('build/rig-validation',{recursive:true})
const dir=await mkdtemp(resolve('build/rig-validation/library-'))
await build({bundle:true,jsx:'automatic',loader:{'.jpg':'dataurl'},define:{'import.meta.env':'{}','import.meta.env.DEV':'true'},outfile:join(dir,'ui.js'),
 plugins:[{name:'isolated',setup(b){
 b.onResolve({filter:/\/(AuthContext|social|desktop)\.ts(x)?$/},a=>({path:a.path,namespace:'stub'}))
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`
 export const useAuth=()=>({user:{id:'a'}}),loadProfileGames=async()=>[],loadSocialOverview=async()=>({friends:[]})
 let settings={rigGameProfiles:[]}
 export const desktopBridge={isAvailable:true,studio:{onGameActivity:()=>()=>{},launchGame:async cmd=>{if(cmd.action==='play'){window.played=cmd.profile;return [{...cmd,state:'Awaiting game'}]}return []},getRig:async()=>({settings,workloads:[]}),updateSettings:async s=>settings=s,onRigGameScanProgress:()=>()=>window.cleaned=true,
 pickRigGameExecutables:async()=>[{name:'Test',path:'C:\\\\Games\\\\Test.exe'}],getRigInstalledGames:async()=>({registered:{},games:[],adapters:[]})}}`}))
 }}],stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {MemoryRouter} from 'react-router-dom'
 import {Workspace} from './src/pages/LibraryPage.tsx'
 const root=createRoot(document.querySelector('#root')),wait=()=>new Promise(r=>setTimeout(r,90))
 const render=id=>root.render(<MemoryRouter><Workspace key={id} uid={id}/></MemoryRouter>)
 const check=(v,m)=>{if(!v)throw Error(m)}
 const find=name=>document.querySelector('[aria-label="'+name+'"]')||[...document.querySelectorAll('button')].find(b=>b.textContent===name)
 const click=async n=>{check(find(n),n);find(n).click();await wait()}
 async function run(){
 render('a');await wait()
 await click('Add Game')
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
 await click('Add Game');await click('Choose executable');await click('Confirm identity and register in My Rig')
 check(find('Favorite Test'),'manual registration')
 await click('Scan for Games')
 await click('Play Test')
 check(window.played&&document.body.innerText.includes('Awaiting game')&&find('Play Test').disabled,'pending launch')
 root.unmount();check(window.cleaned,'cleanup')
 document.title='PASS library interactions'
 }
 run().catch(e=>document.title='FAIL '+e.message)
 `}})
await writeFile(join(dir,'index.html'),'<div id="root"></div><script src="ui.js"></script>')
await writeFile(join(dir,'main.cjs'),`
const {app,BrowserWindow}=require('electron')
app.setPath('userData',require('path').join(__dirname,'profile'))
app.whenReady().then(()=>{
 const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 w.webContents.session.webRequest.onBeforeRequest((r,cb)=>cb({cancel:/^https?:/.test(r.url)}))
 w.on('page-title-updated',(_,t)=>{if(/^(FAIL|PASS)/.test(t)){console.log(t);app.exit(t.startsWith('PASS')?0:1)}})
 w.loadFile(require('path').join(__dirname,'index.html'))
 setTimeout(()=>app.exit(2),15000)
})`)
const r=spawnSync(electron,[join(dir,'main.cjs')],{stdio:'inherit',timeout:22000})
if(r.status!==0)throw Error('Library UI validation failed')
