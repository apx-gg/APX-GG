// Isolated desktop smoke test. Mount the production My Rig component on its own
// with Electron's real preload and settings IPC, without a signed-in profile.
import {build} from 'esbuild'
import {cp,mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import electron from 'electron'
import assert from 'node:assert/strict'
await mkdir('build/rig-validation',{recursive:true})
const dir=await mkdtemp(resolve('build/rig-validation/navigation-'))
const app=join(dir,'desktop'),data=join(dir,'profile')
await cp('electron-dist',app,{recursive:true})
await mkdir(data)
await writeFile(join(data,'rig-game-sessions.json'),JSON.stringify({sessions:[{
  id:'demo-session',gameName:'Timing control',profileId:'timing-control',executables:['RigTimingControl'],
  pids:[1],startedAt:Date.now()-60000,endedAt:Date.now()-1000,state:'completed',appliedActions:[],restoreStatus:'not-needed'
}]}))
await writeFile(join(data,'studio-settings.json'),JSON.stringify({rigBackgroundMonitoring:true,rigGameProfiles:[{
  id:'navigation-control',name:'Navigation control',preset:'balanced',performanceGoal:'balanced',
  executableNames:['RigLabNavigationProbe'],autoBoostApproved:false,allowPlan:false
}]}))
const main=join(app,'main.cjs')
const source=await readFile(main,'utf8')
assert.ok(source.includes('await createSplash();')&&source.includes('mainWindow.show();'))
await writeFile(main,source.replace('await createSplash();','').replace('mainWindow.show();',process.env.APX_RIG_PREVIEW==='1'?'mainWindow.setOpacity(0);mainWindow.showInactive();':'mainWindow.hide();')+
  `\nrequire('electron').app.on('web-contents-created',(_,contents)=>{
    contents.setBackgroundThrottling(false)
    if(process.env.APX_RIG_AUDIT==='1'){
      const log=entry=>require('node:fs').appendFileSync(require('node:path').join(require('electron').app.getPath('userData'),'audit.jsonl'),JSON.stringify(entry)+'\\n')
      const meter=setInterval(()=>{
        const metrics=require('electron').app.getAppMetrics()
        const sum=fn=>metrics.reduce((n,v)=>n+fn(v),0)
        log({at:Date.now(),owners:studioManager.telemetryOwners.count,processes:metrics.length,cpuSeconds:sum(v=>v.cpu.cumulativeCPUUsage),workingMiB:sum(v=>v.memory.workingSetSize)/1024,privateMiB:sum(v=>v.memory.privateBytes||0)/1024})
      },1000)
      contents.once('destroyed',()=>clearInterval(meter))
      contents.on('console-message',e=>{if(e.message?.startsWith('RIG_AUDIT '))log(JSON.parse(e.message.slice(10)))})
    }
    if(!globalThis.receiptDownloadTest){
      globalThis.receiptDownloadTest=true
      contents.session.on('will-download',(_,item)=>{
        const ext=require('node:path').extname(item.getFilename())
        if(!['.json','.csv','.txt'].includes(ext)){item.cancel();return}
        item.setSavePath(require('node:path').join(require('electron').app.getPath('userData'),'export'+ext))
      })
    }
    contents.on('console-message',event=>{
      const title=event.message
      if(title==='RIG_UNMOUNTED')console.info('Rig telemetry owners after unmount',studioManager.telemetryOwners.count)
      console.info('Test renderer',title)
      if(process.env.APX_RIG_PREVIEW==='1'&&/^RIG_VIEW_(Simple|Advanced)$/.test(title)){
        contents.invalidate()
        setTimeout(()=>contents.capturePage(undefined,{stayHidden:true,stayAwake:true}).then(image=>require('node:fs').writeFileSync(require('node:path').join("build/rig-validation",title+'.png'),image.resize({width:900}).toPNG())),350)
      }
      if(title?.startsWith('LAB_TEST_')){
        require('node:fs').writeFileSync(require('node:path').join(require('electron').app.getPath('userData'),'result.txt'),title);
        require('electron').app.quit()
      }
    })
  })
  setTimeout(()=>require('electron').app.quit(),process.env.APX_RIG_AUDIT?160000:70000)\n`)
const dist=join(app,'dist')
const html=await readFile(join(dist,'index.html'),'utf8')
await writeFile(join(dist,'index.html'),html.replace('</head>','<link rel="stylesheet" href="/probe.css"></head>').replace(/src="\/assets\/app-[^"]+\.js"/,'src="/probe.js"'))
await build({entryPoints:['tests/rig-lab-navigation.tsx'],bundle:true,platform:'browser',format:'esm',
  banner:{js:process.env.APX_RIG_AUDIT?'globalThis.rigAudit=true;':''},
  jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},outfile:join(dist,'probe.js')})
const result=spawnSync(electron,['--user-data-dir='+data,app],{windowsHide:true,encoding:'utf8',timeout:process.env.APX_RIG_AUDIT?175000:85000})
assert.equal(result.status,0,result.stderr)
console.log(result.stdout.slice(-900),result.stderr.slice(-400))
if(process.env.APX_RIG_AUDIT)console.log('Audit profile',data)
const outcome=await readFile(join(data,'result.txt'),'utf8')
console.log(outcome)
assert.equal(outcome,'LAB_TEST_PASS simple advanced')
for(const ext of ['json','csv','txt']){
  const file=await readFile(join(data,'export.'+ext),'utf8')
  assert.doesNotMatch(file,/demo-session|Timing control/)
  if(ext==='json')assert.equal(JSON.parse(file).Completeness,'Partial')
  else assert.ok(file.includes(ext==='csv'?'Metric,Value':'APX Performance Receipt'))
}
console.log('Receipt exports and deletion passed')
if(process.env.APX_RIG_AUDIT){
 const rows=(await readFile(join(data,'audit.jsonl'),'utf8')).trim().split('\n').map(JSON.parse)
 const samples=rows.filter(r=>r.at)
 assert.equal(samples.at(-1).owners,0,'Telemetry owner retained after unmount')
 const code=join(dist,'probe.js')
 await writeFile(code,'globalThis.rigRestart=true;'+await readFile(code,'utf8'))
 const again=spawnSync(electron,['--user-data-dir='+data,app],{windowsHide:true,encoding:'utf8',timeout:40000})
 assert.equal(again.status,0,again.stderr)
 assert.equal(await readFile(join(data,'result.txt'),'utf8'),'LAB_TEST_PASS restart')
 console.log('Same-profile restart and telemetry cleanup passed')
}
