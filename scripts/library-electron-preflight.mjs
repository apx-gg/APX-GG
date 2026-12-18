// Isolated, read-only probe. Never calls spawn on a game or launcher.
import electron from 'electron'
import {build} from 'esbuild'
import {spawnSync} from 'node:child_process'
import {mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
if(process.platform!=='win32'||!process.argv.includes('--physical'))throw Error('Physical Windows check requires --physical')
await mkdir('build/rig-validation',{recursive:true})
const dir=await mkdtemp(resolve('build/rig-validation/lib-probe-'))
await build({platform:'node',bundle:true,format:'cjs',external:['electron'],outfile:join(dir,'probe.cjs'),stdin:{resolveDir:process.cwd(),contents:`
import {app} from 'electron'
import {steamClient} from './electron/gameAdapters.ts'
import {RigProcessMonitor} from './electron/studio/RigProcessMonitor.ts'
app.setPath('userData',require('node:path').join(__dirname,'probe'))
app.whenReady().then(async()=>{
 const m=new RigProcessMonitor()
 let signature=false,handler=false,samples=0
 const start=performance.now(),cpu=process.cpuUsage(),rss=process.memoryUsage().rss
 try{
  const file=(await app.getApplicationInfoForProtocol('steam://')).path
  handler=!!file;await steamClient(file);signature=true
 }catch{}
 const off=m.subscribe(s=>{if(s.fullIdentity&&!s.stale&&s.processes.some(p=>p.executablePath&&p.startedAt))samples++})
 m.setActive(true,'library')
 setTimeout(()=>{
  off();m.setActive(false,'library')
  const used=process.cpuUsage(cpu)
  console.log(JSON.stringify({handler,signature,samples,clean:m.snapshot().processes.length===0,elapsedMs:Math.round(performance.now()-start),hostCpuMs:(used.user+used.system)/1000,rssDeltaBytes:process.memoryUsage().rss-rss}))
  app.exit(0)
 },5200)
})
`}})
const result=spawnSync(electron,[join(dir,'probe.cjs')],{windowsHide:true,stdio:'inherit',timeout:22000})
if(result.status!==0)throw Error('Probe failed')
