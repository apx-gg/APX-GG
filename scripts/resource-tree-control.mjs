// Run against the two immutable bundles captured by resource-control.mjs.
import {cp,mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
const builds=process.argv.slice(2)
if(builds.length!==2)throw Error('Expected before and after control folders')
async function control(win,app){
 const fs=require('node:fs'),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const after=process.env.CONTROL_PHASE==='after'
 const rows=[]
 if(after)activeGameplay=true
 let secondary=null
 if(after&&process.env.TEST_DUPLICATE){
  const proc=require('node:child_process').spawn(process.execPath,['--user-data-dir='+app.getPath('userData'),app.getAppPath()],{windowsHide:true,stdio:'ignore',env:{...process.env,DUPLICATE_CHECK:'1'}})
  proc.on('exit',code=>{secondary=code})
 }
 for(let i=0;i<36;i++){
  const s=studioManager.sampleBoost(true).samples.at(-1)
  if(s?.tree&&rows.at(-1)?.at!==s.tree.at)rows.push({...s.tree,profile:s.management?.policy.profile})
  await wait(1010)
 }
 studioManager.sampleBoost(false)
 if(after)activeGameplay=false
 await wait(2500)
 const collector=studioManager.hardware.rigTelemetry
 fs.writeFileSync(process.env.CONTROL_OUT,JSON.stringify({rows,secondary,collectorReleased:!collector.windowsProcess&&!collector.nvidiaProcess}))
 app.quit()
}
const dataset=[]
for(const i of [0,1]){
 const source=join(resolve(builds[i]),'desktop')
 const root=await mkdtemp(resolve('build/rig-validation/tree-')),dir=join(root,'desktop'),data=join(root,'data')
 await cp(source,dir,{recursive:true});await mkdir(data)
 const file=join(dir,'main.cjs'),original=await readFile(file,'utf8')
 const start=original.indexOf('mainWindow.show(); (async function control('),end=original.indexOf('styleNativeCaption(mainWindow);',start)
 if(start<0||end<0)throw Error('Expected instrumented window')
 await writeFile(file,original.slice(0,start)+`
 if(process.env.DUPLICATE_CHECK)process.exit(3)
 mainWindow.hide();(${control})(mainWindow,require('electron').app).catch(e=>{console.error(e);process.exit(2)})
 `+original.slice(end))
 const out=join(root,'measure.json')
 const result=spawnSync(electron,['--user-data-dir='+data,dir],{windowsHide:true,timeout:65000,encoding:'utf8',env:{...process.env,CONTROL_OUT:out,CONTROL_PHASE:i?'after':'before'}})
 if(result.status!==0)throw Error(result.stderr.slice(-800))
 dataset.push(JSON.parse(await readFile(out,'utf8')))
 await writeFile('docs/rig-resource-tree.json',JSON.stringify(dataset,null,2))
}

