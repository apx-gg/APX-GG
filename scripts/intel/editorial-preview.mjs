// Isolated UI. Supply only public feed fields in build/rig-validation/editorial.json.
import {build} from 'esbuild'
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
const dir=resolve('build/rig-validation/editorial')
mkdirSync(dir,{recursive:true})
const data=JSON.parse(readFileSync(dir+'.json','utf8'))
const css=['app-','IntelPage-'].map(prefix=>readFileSync('dist/assets/'+readdirSync('dist/assets').find(x=>x.startsWith(prefix)&&x.endsWith('.css')),'utf8')).join('\n')
writeFileSync(dir+'/style.css',css)
writeFileSync(dir+'/index.html','<!doctype html><html class="dark"><meta charset=utf-8><link rel=stylesheet href="style.css"><body style="background:#0c0c0f"><div id=root></div><script src="preview.js"></script>')
function mock(data){
 const items=data.intel_articles.map((a,i)=>({...a,signals:[],intel_saved:i===0?[{article_id:a.id}]:[],saved_at:i===0?a.published:null,intel_feedback:[]}))
 const following=['siege','cs2','apex','call_of_duty','dota2']
 function query(name,args={}){
  let rows=({ ...data,intel_articles:items,intel_personal_pool:items.filter(a=>!args.game||args.game===a.game_id),intel_preferences:following.map(game_id=>({game_id,following:true})),intel_cache_ttl:60,is_apx_feedback_admin_session:false,intel_categories:[...new Set(items.flatMap(a=>a.categories))].map(name=>({name}))})[name]??[]
  return new Proxy({},{get(_,key,p){
   if(key==='then')return resolve=>resolve({data:rows,status:200})
   return (...args)=>{
    if(key==='maybeSingle')rows=null
    if(key==='select'&&args[0]?.includes('!inner'))rows=rows.filter(a=>a.intel_saved.length)
    if(key==='range')rows=rows.slice(args[0],args[1]+1)
    if(key==='eq'&&args[0]==='game_id')rows=rows.filter(a=>a.game_id===args[1])
    if(key==='overlaps')rows=rows.filter(a=>a.categories.some(c=>args[1].includes(c)))
    if(key==='not'&&args[0]==='categories')rows=rows.filter(a=>!a.categories.some(c=>args[2].includes(c)))
    return p
   }
  }})
 }
 return {from:query,rpc:query,channel:()=>({on:()=>({subscribe:()=>({})})}),removeChannel(){}}
}
await build({bundle:true,outfile:dir+'/preview.js',jsx:'automatic',define:{'import.meta.env':JSON.stringify({DEV:true,VITE_SUPABASE_URL:'https://example.invalid',VITE_SUPABASE_PUBLISHABLE_KEY:'fixture'})},loader:{'.jpg':'dataurl','.png':'dataurl','.webp':'dataurl'},stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import {IntelPage} from './src/pages/IntelPage'
import {MemoryRouter} from 'react-router-dom'
import {createRoot} from 'react-dom/client'
createRoot(document.querySelector('#root')).render(<MemoryRouter><IntelPage/></MemoryRouter>)`},
plugins:[{name:'offline',setup(b){
 b.onResolve({filter:/AuthContext|AppState|resourcePolicy|platform\/desktop|studio\/desktopRecorder|lib\/supabase/},()=>({path:'offline',namespace:'test'}))
 b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const useAuth=()=>({user:{id:'fixture'},profile:{display_name:'Player'}}),useAppState=()=>({notificationsEnabled:false}),useResourcePolicy=()=>({optional:true}),desktopBridge={},desktopRecorder={getRecordingState:()=> 'idle'},supabase=(${mock.toString()})(${JSON.stringify(data)})`}))
}}]})
async function capture(expected){
 const {app,BrowserWindow}=require('electron')
 app.setPath('userData',require('node:fs').mkdtempSync(__dirname+'/profile-'))
 await app.whenReady()
 const win=new BrowserWindow({show:false,useContentSize:true,webPreferences:{backgroundThrottling:false}})
 win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','wss://*/*']},(_,done)=>done({cancel:true}))
 win.webContents.on('console-message',d=>console.log(d.message?.slice(0,140)))
 await win.loadFile(__dirname+'/index.html')
 const js=s=>win.webContents.executeJavaScript(s)
 const wait=()=>new Promise(r=>setTimeout(r,340))
 await wait()
 console.log(await js("document.body.innerText.slice(0,160)"))
 for(const width of [1280,1920,2560]){
  win.setContentSize(width,width*9/16)
  for(const name of ['For You','All Intel','Patch Notes','Game News','Saved','Meta Watch','Competitive','Ask Intel','Settings']){
   await js("Array.from(document.querySelectorAll('nav[aria-label=Intel] button')).find(b=>b.textContent==="+JSON.stringify(name)+").click();window.scrollTo(0,0)")
   await wait()
   async function save(label){
    const info=await js("({width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,hero:document.querySelector('.ed-hero')?.offsetHeight,cards:document.querySelectorAll('.ed-story').length})")
    console.log(label,JSON.stringify(info))
    if((name==='For You'&&!info.cards)||info.width!==width||info.overflow||info.hero>300)throw Error(label)
    await win.webContents.capturePage()
    await new Promise(r=>setTimeout(r,130))
    require('node:fs').writeFileSync(__dirname+'/'+width+'-'+label.replaceAll(' ','-')+'.png',(await win.webContents.capturePage()).toPNG())
   }
   if(name==='Patch Notes'&&await js("Array.from(document.querySelectorAll('.ed-kicker')).some(n=>n.textContent.endsWith('Game news'))"))throw Error('Patch filter')
   await save(name)
   if(name==='For You'&&!await js("new Set(Array.from(document.querySelectorAll('.ed-read'),n=>n.querySelector('strong').textContent+n.querySelector('time').title+n.querySelector('.ed-by').textContent.split(' · ')[0])).size===document.querySelectorAll('.ed-read').length"))throw Error('Repeated headline in snapshot')
   if(name==='All Intel'){
    await js("document.querySelector('.ed-read').click()")
    await wait()
    if(!await js("!!document.querySelector('dialog[open] a[href^=https]')"))throw Error('reader')
    await save('Reader')
    await js("document.querySelector('.ed-reader header button').click()")
    await wait()
    await js("document.querySelector('select[aria-label=Game]').value='siege';document.querySelector('select[aria-label=Game]').dispatchEvent(new Event('change',{bubbles:true}))")
    await wait()
    if(!await js("document.querySelectorAll('.ed-story').length==="+expected+"&&Array.from(document.querySelectorAll('.ed-kicker')).every(x=>x.textContent.includes('Siege'))"))throw Error('Game filter')
    await wait()
   }
  }
 }
 app.quit()
}
writeFileSync(dir+'/main.cjs','('+capture.toString()+')('+data.intel_articles.filter(a=>a.game_id==='siege').length+').catch(e=>{console.error(e);process.exit(1)})')
if(spawnSync(electron,[dir+'/main.cjs'],{stdio:'inherit',timeout:120000}).status!==0)throw Error('Preview failed')
