// Read-only. Do not invoke a client or a game. Emit counts only.
import {build} from 'esbuild'
import {RigGameDiscovery} from './library-scan.mjs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
const b=await build({entryPoints:['electron/gameAdapters.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {steamClient,gamePath}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'))
if(process.platform==='win32'&&process.argv.includes('--physical')){
 const begin=performance.now(),cpu=process.cpuUsage(),rss=process.memoryUsage().rss
 const {games}=await new RigGameDiscovery().quickScan(process.platform,process.env,['steam'])
 let signed=false,client=false
 try{
  const result=await promisify(execFile)(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',"(Get-Process -Name steam -ErrorAction Stop | Select-Object -First 1).Path"],{windowsHide:true,timeout:5000})
  if(result.stdout.trim()){
   client=true
   await steamClient(result.stdout.trim())
   signed=true
  }
 }catch{/* unavailable */}
 const used=process.cpuUsage(cpu)
 console.log({client,signed,manifests:games.length,folders:games.filter(g=>g.installVerified).length,withCandidates:games.filter(g=>g.executableCandidates.some(f=>gamePath(f.path,g.installPath))).length,ms:Math.round(performance.now()-begin),nodeCPUms:(used.user+used.system)/1000,rssDelta:process.memoryUsage().rss-rss})
}
