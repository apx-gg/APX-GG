// Isolated IPC / retention control. No real voice, recording, or game.
import {cp,mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
await mkdir('build/rig-validation',{recursive:true})
const root=await mkdtemp(resolve('build/rig-validation/soak-'))
const dir=join(root,'desktop'),data=join(root,'profile')
await cp('electron-dist',dir,{recursive:true});await mkdir(data)
async function run(win,app){
 const fs=require('node:fs'),wait=ms=>new Promise(r=>setTimeout(r,ms)),rows=[]
 const send=cmd=>win.webContents.executeJavaScript('window.apxDesktop.studio.'+cmd)
 const read=()=>send('resourceMonitor(true)')
 const start=Date.now()
 let result=await read()
 if(process.env.RECHECK){
  if(result.prefs.automatic||result.report.policy.profile!=='Battery Saver')throw Error('Profile lost')
  fs.writeFileSync(process.env.CONTROL_OUT,'ok')
  app.quit()
  return
 }
 for(let i=0;i<60;i++){
  await send("resourceRoute('"+(i%2?'Rig':'Studio')+"')")
  await send('setRigMonitoring(true)')
  if(i===10)await send('resourceMonitor(true,'+JSON.stringify({...result.prefs,automatic:false,preferred:'Battery Saver'})+')')
  if(i===20)await send("resourceActivity('compatibility','buffering')")
  if(i===40)await send("resourceActivity('compatibility','idle')")
  await wait(1000)
  await send('setRigMonitoring(false)')
  await wait(1000)
  result=await read()
  const t=result.samples.at(-1)?.tree
  if(result.samples.length>125||result.report.events.length>64)throw Error('Unbounded response')
  rows.push({seconds:(Date.now()-start)/1000,profile:result.report.policy.profile,events:result.report.events.length,locks:result.report.protected,tree:t})
 }
 if(!rows[21].locks.some(x=>x.includes('buffering'))||rows.at(-1).locks.some(x=>x.includes('buffering')))throw Error('Protected lease drift')
 await send('resourceMonitor(false)')
 await wait(2500)
 const collector=studioManager.hardware.rigTelemetry
 if(collector.windowsProcess||collector.nvidiaProcess)throw Error('Unreleased collector')
 fs.writeFileSync(process.env.CONTROL_OUT,JSON.stringify(rows))
 app.quit()
}
const file=join(dir,'main.cjs'),source=await readFile(file,'utf8')
await writeFile(file,source.replace('mainWindow.show();',`mainWindow.hide(); (${run})(mainWindow,require('electron').app).catch(e=>{console.error(e);process.exit(2)})`))
for(const recheck of ['','yes']){
 const out=join(root,recheck?'check':'samples')
 const proc=spawnSync(electron,['--user-data-dir='+data,dir],{windowsHide:true,timeout:170000,encoding:'utf8',env:{...process.env,RECHECK:recheck,CONTROL_OUT:out}})
 if(proc.status!==0)throw Error(proc.stderr.slice(-1200))
 if(!recheck)await writeFile('docs/rig-resource-soak.json',JSON.stringify(JSON.parse(await readFile(out,'utf8')),null,2))
 else if(await readFile(out,'utf8')!=='ok')throw Error('Restart failed')
}
console.log('60 ownership cycles, observer cleanup and restart passed')

