// Read-only IPC control using the production preload and a disposable profile.
import {cp,mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import electron from 'electron'
import {readings,revision} from '../src/rig/tuning.ts'
await mkdir('build/rig-validation',{recursive:true})
const root=await mkdtemp(resolve('build/rig-validation/tuning-'))
const dir=join(root,'desktop'),data=join(root,'profile'),output=join(root,'control.json')
await cp('electron-dist',dir,{recursive:true})
await mkdir(data)
async function check(win,app){
 const call=cmd=>win.webContents.executeJavaScript('window.apxDesktop.studio.'+cmd)
 await call('setRigMonitoring(true)')
 try{
  const {system}=await call('getRig()')
  await new Promise(resolve=>setTimeout(resolve,7000))
  const now=await call('getRig()')
  const view=await call("tuning({kind:'inspect'})")
  const info={system:now.system,adapters:view.adapters,at:Date.now(),inventory:!!system.hardwareInventoryReadAt}
  require('node:fs').writeFileSync(process.env.TUNING_REPORT,JSON.stringify(info))
 }finally{await call('setRigMonitoring(false)')}
 app.quit()
}
const main=join(dir,'main.cjs')
const source=await readFile(main,'utf8')
await writeFile(main,source.replace('mainWindow.show();',`mainWindow.hide(); (${check})(mainWindow,require('electron').app).catch(e=>{console.error(e);process.exit(1)})`))
const p=spawnSync(electron,['--user-data-dir='+data,dir],{windowsHide:true,encoding:'utf8',timeout:45000,env:{...process.env,TUNING_REPORT:output}})
if(p.status!==0)throw Error(p.stderr.slice(-700))
const {system,at,adapters}=JSON.parse(await readFile(output,'utf8'))
const result={revision,cpu:system.cpuModel,os:system.operatingSystem,drivers:system.gpuAdapters?.map(({name,driver})=>({name,driver})),adapters,
 observed:new Date(at).toISOString(),capabilities:readings(system,0,at)}
await writeFile('docs/rig-tuning-readings.json',JSON.stringify(result,null,2))
console.log(result.cpu,result.drivers,result.capabilities.filter(r=>r.value).map(r=>[r.id,r.value]))

