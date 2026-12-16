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
await build({define:{'import.meta.env.VITE_SUPABASE_URL':'"https://example.invalid"','import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':'"fixture"'},bundle:true,loader:{'.jpg':'dataurl','.png':'dataurl','.webp':'dataurl'},jsx:'automatic',outfile:join(dir,'ui.js'),stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {EcosystemWidget} from './src/intel/Ecosystem.tsx'
 import {widgets as ecosystemWidgets} from './src/intel/ecosystem.ts'
 import {MemoryRouter} from 'react-router-dom'
 import AskIntel,{ResponseCard} from './src/intel/AskIntel.tsx'
 import {AskWidget} from './src/intel/AskEntry.tsx'
 import {createRoot} from 'react-dom/client'
 import {IntelWidget,GameIntelligence} from './src/intel/IntelWidget'
 import {widgets} from './src/intel/experience'
 import {PersonalHome} from './src/intel/PersonalHome'
 import {PersonalSettings} from './src/intel/PersonalSettings'
 import {normalize} from './src/intel/personal'
 import Competitive from './src/intel/Competitive.tsx'
 import {CompetitiveWidget} from './src/intel/CompetitionViews'
 import {empty,widgetNames} from './src/intel/competitive.ts'
 import {MetaWidget,metaWidgets,Comparison,CharacterIntelligence} from './src/intel/MetaViews'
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
   if(depth==='Detailed'&&!document.body.innerText.includes('Revision 1 · Recorded'))throw Error('Missing revision history')
   if(!document.body.innerText.includes('2 m/s to 3 m/s')||!document.querySelector('details a'))throw Error('Depth lost evidence')
  }
  const p=normalize({games:{siege:{tier:'Primary'}}})
  const defaults={styles:['Competitive'],platforms:['PC']}
  const games=[{id:'siege',title:'Siege'},{id:'minecraft',title:'Minecraft'}]
  root.render(<PersonalHome sources={[{game_id:'siege',method:'steam',enabled:true,verified:true,succeeded:new Date().toISOString(),minutes:60}]} games={games} following={['siege']} defaults={defaults} p={p} last={null} game="" category="" search="" filter={()=>{}} render={()=>null} refresh={()=>{}}/>)
  await find('section button[aria-expanded]')
  if(!document.body.innerText.includes('Welcome, Fixture')||!document.body.innerText.includes("You're all caught up.")||!document.body.innerText.includes('Fixture update'))throw Error('For You landing '+document.body.innerText.slice(0,300))
  root.render(<PersonalHome key="offline" games={games} sources={[]} following={['siege']} defaults={defaults} p={p} last={null} game="" category="" search="" filter={()=>{}} render={()=>null} refresh={()=>{}}/>)
  await find('.intel-warning')
  if(document.body.innerText.includes("You're all caught up."))throw Error('Stale sources misreported')
  const row={a:{id:'fixture',game_id:'siege',revision:1,scope:{status:'confirmed live'},title:'Fixture update',opened:'2026-01-01',published:'2026-01-01',saved_at:'2026-01-01'},major:true,important:true,live:true,tags:['Performance'],reasons:['Reviewed']}
  const snapshot={rows:[row],digest:[row],settings:p,main:'siege',ready:true,followed:1,unavailable:0}
  let selected
  const onArticle=(id,game)=>{selected=[id,game]}
  root.render(<>{widgets.flatMap(section=>['compact','standard','expanded'].map(size=><IntelWidget key={size+section} snapshot={snapshot} size={size} section={section} onArticle={onArticle}/>))}
   <GameIntelligence snapshot={snapshot} gameId="siege" channel="Performance" onArticle={onArticle}/></>)
  const widget=await find('[data-size=compact] button')
  widget.click()
  if(document.querySelectorAll('[data-size] button').length!==19||selected.join('/')!=='fixture/siege')throw Error('Widget contract')
  let saved
  root.render(<PersonalSettings initial={p} defaults={defaults} games={games} tags={['Ranked']} save={v=>saved=v} feedback={[]} clear={()=>{}} reset={()=>{}}/>)
  const choose=await find('select')
  const changeGame=async id=>{choose.value=id;choose.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,40))}
  const press=label=>Array.from(document.querySelectorAll('button')).find(b=>b.innerText===label).click()
  await changeGame('siege')
  press('Anchoring')
  await new Promise(r=>setTimeout(r,40))
  for(const experience of ['Casual','Customize','Competitive','Hybrid']){
   press(experience)
   await new Promise(r=>setTimeout(r,30))
   if(!Array.from(document.querySelectorAll('[aria-pressed=true]')).some(b=>b.innerText===experience))throw Error('Experience selection')
  }
  await changeGame('minecraft')
  if(document.body.innerText.includes('Anchoring'))throw Error('Role leaked')
  press('Casual')
  await new Promise(r=>setTimeout(r,40))
  press('Save intelligence preferences')
  if(!saved?.games.siege.roles.includes('Anchoring')||!saved?.games.minecraft.styles.includes('Casual'))throw Error('Game overrides lost')
  const stat={game:'siege',entity:'Simulated',kind:'Attacker',play:'Ranked',metric:'Pick rate',definition:'Fixture',method:'Fixture',source:'Fixture',version:'1',map:'All',platform:'PC',region:'EU',bracket:'Gold',roles:[],sample:100000,limitations:'Simulation only',retrieved:new Date().toISOString(),url:'https://example.org/',batch:'b',value:10,start:'2026-01-08',end:'2026-01-15'}
  const sequence=[{...stat,batch:'a',value:0,start:'2026-01-01',end:'2026-01-08'},stat]
  const meta={game:'siege',series:[sequence],favorites:['Simulated'],links:[],coverage:'Fixture only'}
  root.render(<><div id="meta">{metaWidgets.flatMap(kind=>['compact','standard','expanded'].map(size=><MetaWidget key={size+kind} snapshot={meta} kind={kind} size={size}/>))}</div>
   <CharacterIntelligence rows={sequence} links={[]}/><Comparison a={stat} b={{...stat,entity:'Simulated B'}}/></>)
  await new Promise(r=>setTimeout(r,80))
  if(document.querySelectorAll('#meta section').length!==15||document.querySelectorAll('figure circle').length!==2||!document.body.innerText.includes('10.00 pp')||!document.body.innerText.includes('Simulated B'))throw Error('Meta comparison')
  root.render(<CharacterIntelligence active={false} rows={sequence} links={[]}/>)
  await new Promise(r=>setTimeout(r,50))
  if(document.querySelector('figure'))throw Error('Paused chart')
  const competitive={game:'siege',entries:[{key:'match:demo',kind:'Match',name:'Simulated winner',status:'Completed',refs:[],proof:{},url:'https://example.org/'}],preferences:empty,stats:[]}
  root.render(<div id="competition">{widgetNames.flatMap(kind=>['compact','standard','expanded'].map(size=><CompetitiveWidget key={size+kind} snapshot={competitive} kind={kind} size={size}/>))}</div>)
  await new Promise(r=>setTimeout(r,80))
  if(document.querySelectorAll('#competition section').length!==18||document.body.innerText.includes('Simulated winner'))throw Error('Competition spoilers')
  document.querySelector('#competition button').click()
  await new Promise(r=>setTimeout(r,50))
  if(!document.body.innerText.includes('Simulated winner'))throw Error('Competition reveal')
  window.allowCompetition=true
  root.render(<Competitive games={games} p={p} defaults={defaults} following={['siege']}/>)
  await new Promise(r=>setTimeout(r,100))
  for(const label of ['Schedule','Matches','Teams','Players','Standings','Competitive updates','Following','Overview']){
   press(label)
   await new Promise(r=>setTimeout(r,30))
   if(!document.body.innerText.includes('No verified information')||!document.querySelector('nav [aria-pressed=true]')?.innerText.includes(label))throw Error('Competitive navigation '+label)
  }
  const fact={text:'**Example** pick rate · 12%',kind:'Statistic',unit:'%',number:12,url:'https://example.org/',source:'Simulated source',quote:'Fixture evidence only',status:'Reviewed',location:'b · Example · Pick rate'}
  root.render(<MemoryRouter>{['compact','standard','expanded'].map(size=><AskWidget key={size} size={size}/>)}<ResponseCard a={{summary:'Simulation',notes:[],facts:[fact]}}/></MemoryRouter>)
  await new Promise(r=>setTimeout(r,80))
  if(document.querySelectorAll('input[aria-label="Quick question"]').length!==3||document.querySelector('meter')?.value!==12)throw Error('Ask layouts')
  press('[1] Simulated source')
  await new Promise(r=>setTimeout(r,50))
  if(!document.querySelector('aside')?.innerText.includes('Fixture evidence only'))throw Error('Ask source')
  root.render(<AskIntel uid="fixture" games={games} following={['siege']}/>)
  await new Promise(r=>setTimeout(r,80))
  for(const m of ['Detailed','Research','Quick']){
   press(m)
   await new Promise(r=>setTimeout(r,35))
   if(document.querySelector('form [aria-pressed=true]')?.innerText!==m)throw Error('Ask modes')
  }
  document.querySelector('fieldset input[type=checkbox]').click()
  await new Promise(r=>setTimeout(r,30))
  press('Upcoming matches')
  await new Promise(r=>setTimeout(r,30))
  if(document.querySelector('textarea').value!=='Upcoming matches')throw Error('Ask suggestion')
  press('Private context')
  await new Promise(r=>setTimeout(r,60))
  const permission=document.querySelector('select[aria-label="Gameplay Analysis access"]')
  if(!permission||permission.value!=='Disabled'||document.querySelectorAll('select[aria-label$=" access"]').length!==7)throw Error('Default context permissions')
  permission.value='Once'
  permission.dispatchEvent(new Event('change',{bubbles:true}))
  await new Promise(r=>setTimeout(r,40))
  press('Review selected sources')
  await new Promise(r=>setTimeout(r,80))
  if(permission.value!=='Disabled'||!document.body.innerText.includes('sample analyses excluded'))throw Error('Private review')
  press('Revoke Gameplay Analysis')
  await new Promise(r=>setTimeout(r,40))
  if(document.body.innerText.includes('No eligible records returned'))throw Error('Revoke')
  root.render(<div id="ecosystem">{ecosystemWidgets.flatMap(kind=>['compact','standard','expanded'].map(size=><EcosystemWidget key={size+kind} kind={kind} rows={[]} size={size}/>))}</div>)
  await new Promise(r=>setTimeout(r,70))
  if(document.querySelectorAll('#ecosystem section').length!==15)throw Error('Ecosystem layouts')
  root.unmount()
  document.title='PASS'
 }
 check().catch(e=>document.title='FAIL '+e.message)
`},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/AuthContext|AppState|resourcePolicy|platform\/desktop|studio\/desktopRecorder/},()=>({path:'context',namespace:'shell'}))
 b.onLoad({filter:/.*/,namespace:'shell'},()=>({contents:`export const useAuth=()=>({profile:{display_name:'Fixture'}}),useAppState=()=>({notificationsEnabled:false}),useResourcePolicy=()=>({optional:!!window.allowCompetition}),desktopBridge={},desktopRecorder={getRecordingState:()=> 'idle'}`}))
 b.onResolve({filter:/lib\/supabase/},()=>({path:'mock',namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase={from(name){return new Proxy({},{get:(target,key,proxy)=>key==="throwOnError"?async()=>({data:name==="comp_prefs"?null:[]}):()=>proxy})},rpc(name){return {abortSignal:async()=>({data:name==="intel_reader_history"?[{revision:1,recorded:"2026-01-01",corrects:0}]:name==="intel_personal_pool"?'+JSON.stringify([{...article,title:'Fixture update',game_id:'siege',state:'verified',signals:[],reviewed:null}])+':'+JSON.stringify(report)+'})}}}'}))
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
console.log('Evidence, depth, For You, fresh and unavailable briefings, 18 widget layouts, library, presets, game overrides, 15 Meta layouts, comparison, chart suspension, 18 competitive layouts, spoiler reveal, eight competitive tabs, Ask widgets, citations, modes, temporary composer, scoped review, revocation, 15 ecosystem layouts and unmount passed')
