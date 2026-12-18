// Isolated, signed-out APX with local renderer and blocked remote renderer requests.
import {mkdir,mkdtemp,cp,writeFile,readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
await mkdir('build/rig-validation',{recursive:true})
const root=await mkdtemp(resolve('build/rig-validation/intel-'))
await cp('electron-dist',join(root,'electron-dist'),{recursive:true})
await cp('dist',join(root,'dist'),{recursive:true})
await writeFile(join(root,'package.json'),JSON.stringify({name:'apx-intel-control',main:'electron-dist/main.cjs'}))
async function measure(win,app){
 const rows=[],wait=ms=>new Promise(r=>setTimeout(r,ms))
 await wait(3000)
 if(!win.webContents.getURL().startsWith('apx://app/')||!await win.webContents.executeJavaScript("document.body.innerText.trim().length>0"))throw Error('No rendered app')
 for(const phase of ['inactive','minimized']){
  if(phase==='minimized')win.minimize()
  await wait(1500)
  if(win.isMinimized()!==(phase==='minimized'))throw Error('Unexpected window state')
  app.getAppMetrics()
  for(let i=0;i<4;i++){
   await wait(1500)
   const m=app.getAppMetrics(),cpu=m.map(r=>r.cpu.percentCPUUsage)
   rows.push({phase,processes:m.length,cpu:cpu.every(x=>Number.isFinite(x)&&x>=0)?+cpu.reduce((a,b)=>a+b,0).toFixed(3):null,MiB:+(m.reduce((a,b)=>a+b.memory.workingSetSize,0)/1024).toFixed(1),blocked:globalThis.blocked})
  }
 }
 require('node:fs').writeFileSync(process.env.RESULT,JSON.stringify(rows,null,2)+'\n')
 app.quit()
}
const file=join(root,'electron-dist/main.cjs'),src=await readFile(file,'utf8')
await writeFile(file,src.replace('void mainWindow.loadURL("apx://app/app");',`globalThis.blocked=0;mainWindow.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','wss://*/*']},(_,cb)=>{globalThis.blocked++;cb({cancel:true})});void mainWindow.loadURL("apx://app/app");`).replace('mainWindow.show();',`mainWindow.show();(${measure})(mainWindow,require('electron').app).catch(e=>{console.error(e);process.exit(2)})`))
const result=join(root,'metrics.json')
const p=spawnSync(electron,['--user-data-dir='+join(root,'user'),root],{windowsHide:true,encoding:'utf8',timeout:45000,env:{...process.env,APX_ELECTRON_DEV_SERVER_URL:'',RESULT:result}})
if(p.status!==0)throw Error(p.stderr.slice(-700))
await cp(result,'docs/apx-intel-desktop-samples.json')
console.log(await readFile(result,'utf8'))
