import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { FrameSeries } from '../../src/rig/boostMetrics.js'

type Feed={clients:Map<FrameSeries,(()=>void)|undefined>;epoch:number;header:string;provider:string;close:()=>Promise<void>}
const feeds=new Map<number,Feed>()
export function captureFrames(pid: number, series = new FrameSeries(), onStart?:()=>void) {
  const root = process.env.SystemRoot
  const base = process.env['ProgramFiles(x86)']
  const exe = process.env.APX_PRESENTMON_PATH || (base && join(base, 'RivaTuner Statistics Server', 'Plugins', 'Client', 'PresentMonDataProvider', 'PresentMon-2.3.1-x64.exe'))
  if (!root || !exe || !/^[a-z]:\\/i.test(exe) || !/\\PresentMon[-\d.x]*\.exe$/i.test(exe)) return null
  if (process.platform !== 'win32' || !Number.isSafeInteger(pid) || pid <= 0) return null
  let feed=feeds.get(pid)
  if(!feed){
    feed=createFeed(exe,root,pid)
    feeds.set(pid,feed)
  }
  const shared=feed
  shared.clients.set(series,onStart)
  if(shared.epoch){
    series.start(shared.epoch)
    if(shared.header)series.ingest(shared.header,pid)
    onStart?.()
  }
  let stopped=false
  return {
    read(){
      const frames=series.summary(),status=shared.provider
      if(frames&&!status.startsWith('Waiting'))frames.current=null
      return {frames,provider:frames&&status.startsWith('Waiting')?'PresentMon · application presents':status}
    },
    async stop(){
      if(stopped)return
      stopped=true
      if(onStart&&shared.clients.size>1&&shared.epoch)await new Promise(resolve=>setTimeout(resolve,1800))
      if(shared.clients.size===1){
        feeds.delete(pid)
        await shared.close()
      }
      shared.clients.delete(series)
    }
  }
}
function createFeed(exe:string,root:string,pid:number){
  const feed:Feed={clients:new Map(),epoch:0,header:'',provider:'Checking PresentMon signature',close:async()=>{
    stopped=true
    if(check.exitCode===null)check.kill()
    await stream?.stop()
  }}
  let stream: ReturnType<typeof openCapture> | undefined
  let stopped = false
  const check = execFile(join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'), [
    '-NoProfile', '-NonInteractive', '-Command',
    "$env:PSModulePath=$PSHOME+'\\Modules'; $s=Get-AuthenticodeSignature -LiteralPath $env:APX_PRESENTMON_PATH; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notlike 'CN=Intel Corporation,*') {exit 1}"
  ], { windowsHide: true, timeout: 10000, env: {...process.env, APX_PRESENTMON_PATH: exe} }, error => {
    if (stopped) return
    if (error) feed.provider = 'Signed Intel PresentMon unavailable'
    else {
      feed.epoch=Date.now()
      stream=openCapture(exe,pid,feed)
      for(const [consumer,start] of feed.clients){consumer.start(feed.epoch);start?.()}
    }
  })
  return feed
}

function openCapture(exe:string,pid:number,feed:Feed) {
  const name = 'APX-' + randomUUID()
  const child = spawn(exe, ['--process_id', String(pid), '--session_name', name, '--output_stdout',
    '--v1_metrics', '--no_console_stats', '--terminate_on_proc_exit'], { windowsHide: true, stdio: ['ignore','pipe','ignore'] })
  feed.provider = 'Waiting for PresentMon'
  let intentionalStop=false
  const lines = createInterface({ input: child.stdout })
  lines.on('line',line=>{
    if(!feed.header&&/processid/i.test(line))feed.header=line
    for(const consumer of feed.clients.keys())consumer.ingest(line,pid)
  })
  child.on('error',()=>{feed.provider='PresentMon unavailable'})
  child.on('exit',code=>{
    feed.provider=code===0?'Capture ended':'PresentMon stopped or access denied'
    if(code!==0&&!intentionalStop)for(const consumer of feed.clients.keys())consumer.markCaptureInterruption()
  })
  return {
    async stop() {
      intentionalStop=true
      // ETW can deliver the last batch after the target exits. Keep stdout
      // readable through trace shutdown, bounded even on provider failure.
      if (child.exitCode === null && child.pid) {
        const drained = new Promise<void>(resolve => {
          const timeout = setTimeout(() => { child.kill(); resolve() }, 4500)
          child.once('close', () => { clearTimeout(timeout); resolve() })
        })
        const stop = spawn(exe, ['--session_name', name, '--terminate_existing_session'], { windowsHide: true, stdio: 'ignore', timeout: 4000 })
        stop.on('error', () => child.kill())
        await drained
      }
      lines.close()
    },
  }
}
