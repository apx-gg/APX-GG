import {cp,mkdtemp,mkdir,readFile,writeFile,readdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
const label=process.argv[2]
if(!['before','after'].includes(label))throw Error('Specify before or after')
await mkdir('build/rig-validation',{recursive:true})
const root=await mkdtemp(resolve('build/rig-validation/resources-')),dir=join(root,'desktop'),data=join(root,'data')
await cp('electron-dist',dir,{recursive:true})
await mkdir(data)
const file=join(dir,'main.cjs'),source=await readFile(file,'utf8')
const rig=(await readdir(join(dir,'dist/assets'))).find(n=>/^RigPage-.*\.js$/.test(n))
if(!rig||!source.includes('mainWindow.show();'))throw Error('Missing renderer')
async function control(win,app,rig){
 const fs=require('node:fs')
 const wait=ms=>new Promise(r=>setTimeout(r,ms))
 const result={startup:Date.now()-Number(process.env.CONTROL_START),phases:{},navigation:[]}
 const sample=()=>{
  const tree=app.getAppMetrics()
  return [tree.reduce((s,m)=>s+m.cpu.percentCPUUsage,0),tree.reduce((s,m)=>s+(m.memory.privateBytes??0),0)/1024,tree.length]
 }
 async function phase(key,n){
  const rows=result.phases[key]=[]
  sample()
  for(let i=0;i<n;i++){await wait(1000);rows.push(sample())}
 }
 await phase('visible',10)
 win.minimize()
 await phase('minimized',10)
 win.restore()
 for(let i=0;i<10;i++){
  const start=Date.now()
  await win.webContents.executeJavaScript("(async()=>{await import('/assets/"+rig+"');const s=window.apxDesktop.studio;await s.setRigMonitoring(true);await s.getRig();return true})()")
  result.navigation.push(Date.now()-start)
  await phase('rig'+i,2)
  await win.webContents.executeJavaScript("window.apxDesktop.studio.setRigMonitoring(false)")
 }
 await phase('settle',12)
 fs.writeFileSync(process.env.CONTROL_OUT,JSON.stringify(result))
 app.quit()
}
await writeFile(file,source.replace('mainWindow.show();',`mainWindow.show(); (${control})(mainWindow,require('electron').app,'${rig}').catch(e=>{console.error(e);require('electron').app.exit(2)})`))
const rows=[]
for(let i=0;i<2;i++){
 const out=join(root,'sample'+i+'.json')
 const result=spawnSync(electron,['--user-data-dir='+data,dir],{timeout:110000,windowsHide:true,encoding:'utf8',env:{...process.env,CONTROL_OUT:out,CONTROL_START:String(Date.now())}})
 if(result.status!==0)throw Error(result.stderr.slice(-1200))
 rows.push(JSON.parse(await readFile(out,'utf8')))
 await writeFile('docs/rig-resource-'+label+'.json',JSON.stringify(rows,null,2))
}

