// Local-only renderer check. No hosted connection, provider or installed profile.
import {build} from 'esbuild'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
import {extract} from './provider.mjs'
import {processPatch} from './processor.mjs'

const root=resolve('build/rig-validation')
await mkdir(root,{recursive:true})
const dir=await mkdtemp(join(root,'intel-evidence-'))
const body='Updated movement speed from 2 m/s to 3 m/s.'
const [item]=extract({appnews:{appid:730,newsitems:[{
 feed_type:1,feedname:'steam_community_announcements',gid:'123',title:'Patch 4.2 now live on PC',
 url:'https://store.steampowered.com/news/externalpost/steam_community_announcements/123',
 appid:730,date:1700000000,contents:body
}] }},730)
const article={...item,id:'fixture',game_id:'cs2',source_id:'cs2-steam',revision:1}
let report
await processPatch({...article,article_id:article.id,body,authority:{id:article.source_id,name:'Fixture source',game:'cs2',
 gid:item.gid,digest:item.digest,retrieved:item.published,published:item.published,title:item.title,status:item.scope.status}},
 (state,data)=>{if(state==='verified')report={...data,processed:item.published,verified_at:item.published}})
if(!report)throw Error('Fixture failed validation')
await build({bundle:true,jsx:'automatic',outfile:join(dir,'ui.js'),stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {PersonalHome} from './src/intel/PersonalHome'
 import {PersonalSettings} from './src/intel/PersonalSettings'
 import {normalize} from './src/intel/personal'
 import {PatchPanel} from './src/intel/PatchPanel'
 const root=createRoot(document.querySelector('main'))
 root.render(<PatchPanel preference={{styles:['Casual'],platforms:['PC'],roles:[],favorites:[],equipment:[],topics:['Movement'],depth:'Standard',tier:'Primary'}} article={${JSON.stringify(article)}}/>)
 async function check(){
  const find=async selector=>{
   for(let n=0;n<60;n++){
    const el=document.querySelector(selector)
    if(el)return el
    await new Promise(r=>setTimeout(r,25))
   }
   throw Error('Missing '+selector)
  }
  ;(await find('button')).click()
  const summary=await find('summary')
  if(!document.body.innerText.includes('What this means for you.'))throw Error('Missing personal section')
  summary.click()
  const evidence=summary.parentElement
  if(!evidence.open||!evidence.innerText.includes('2 m/s to 3 m/s')||!evidence.innerText.includes('4.2')||
    !evidence.innerText.includes('PC')||evidence.querySelector('a').href!==${JSON.stringify(item.url)})throw Error('Evidence mismatch')
  document.querySelector('button[aria-pressed]').click()
  await find('details[open] details summary')
  if(!document.body.innerText.includes('practice')||!document.body.innerText.includes('APX analysis'))throw Error('Missing interpretation')
  const select=document.querySelector('select')
  for(const depth of ['Quick','Detailed','Standard']){
   select.value=depth
   select.dispatchEvent(new Event('change',{bubbles:true}))
   await new Promise(r=>setTimeout(r,30))
   if(!document.body.innerText.includes('2 m/s to 3 m/s')||!document.querySelector('details a'))throw Error('Depth lost evidence')
  }
  const p=normalize({games:{siege:{tier:'Primary'}}})
  const defaults={styles:['Competitive'],platforms:['PC']}
  const games=[{id:'siege',title:'Siege'},{id:'minecraft',title:'Minecraft'}]
  root.render(<PersonalHome games={games} following={['siege']} defaults={defaults} p={p} last={null} game="" category="" search="" filter={()=>{}} render={()=>null} refresh={()=>{}}/>)
  await find('section button[aria-expanded]')
  if(!document.body.innerText.includes('Welcome, Fixture')||!document.body.innerText.includes('No new verified developments')||!document.body.innerText.includes('Fixture update'))throw Error('For You landing '+document.body.innerText.slice(0,300))
  let saved
  root.render(<PersonalSettings initial={p} defaults={defaults} games={games} tags={['Ranked']} save={v=>saved=v} feedback={[]} clear={()=>{}} reset={()=>{}}/>)
  const choose=await find('select')
  const changeGame=async id=>{choose.value=id;choose.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,40))}
  const press=label=>Array.from(document.querySelectorAll('button')).find(b=>b.innerText===label).click()
  await changeGame('siege')
  press('Anchoring')
  await changeGame('minecraft')
  if(document.body.innerText.includes('Anchoring'))throw Error('Role leaked')
  press('Casual')
  await new Promise(r=>setTimeout(r,40))
  press('Save intelligence preferences')
  if(!saved?.games.siege.roles.includes('Anchoring')||!saved?.games.minecraft.styles.includes('Casual'))throw Error('Game overrides lost')
  root.unmount()
  document.title='PASS'
 }
 check().catch(e=>document.title='FAIL '+e.message)
`},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/AuthContext|AppState|resourcePolicy|platform\/desktop|studio\/desktopRecorder/},()=>({path:'context',namespace:'shell'}))
 b.onLoad({filter:/.*/,namespace:'shell'},()=>({contents:`export const useAuth=()=>({profile:{display_name:'Fixture'}}),useAppState=()=>({notificationsEnabled:false}),useResourcePolicy=()=>({optional:false}),desktopBridge={},desktopRecorder={}`}))
 b.onResolve({filter:/lib\/supabase/},()=>({path:'mock',namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase={rpc(name){return {abortSignal:async()=>({data:name==="intel_personal_pool"?'+JSON.stringify([{...article,title:'Fixture update',game_id:'siege',state:'verified',signals:[],reviewed:null}])+':'+JSON.stringify(report)+'})}}}'}))
}}]})
await writeFile(join(dir,'index.html'),'<meta charset="utf-8"><main></main><script src="ui.js"></script>')
await writeFile(join(dir,'main.cjs'),`
const {app,BrowserWindow}=require('electron')
app.setPath('userData',require('path').join(__dirname,'profile'))
app.whenReady().then(()=>{
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.on('page-title-updated',(_,title)=>{if(/^(FAIL|PASS)/.test(title)){console.log(title);app.exit(title==='PASS'?0:1)}})
 win.loadFile(require('path').join(__dirname,'index.html'))
 setTimeout(()=>app.exit(2),10000)
})
`)
const result=spawnSync(electron,[join(dir,'main.cjs')],{stdio:'inherit',timeout:20000})
if(result.status!==0)throw Error('Evidence UI fixture failed')
console.log('Evidence, personal section, depth, For You, empty briefing, game overrides and unmount passed')
