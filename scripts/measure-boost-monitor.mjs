// Read-only local smoke measurement. No optimization adapters or game launch.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
if (process.platform !== 'win32') throw Error('Requires Windows')
const { outputFiles } = await build({ entryPoints: ['electron/studio/RigProcessMonitor.ts'], bundle: true, platform: 'node', format: 'esm', write: false })
const { RigProcessMonitor } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const monitor = new RigProcessMonitor()
let samples = 0
monitor.subscribe(s => { if (!s.stale) samples++ })
const pulse = () => monitor.setActive(true, 'game-boost')
const lease = setInterval(pulse, 4000)
try {
  pulse()
  await wait(3000)
  const pid = monitor.child?.pid
  if (!pid) throw Error('Worker unavailable')
  const read = () => JSON.parse(execFileSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',
    'Get-Process -Id ' + pid + ' | Select-Object CPU,WorkingSet64 | ConvertTo-Json -Compress'], {windowsHide:true,encoding:'utf8'}))
  const start = read()
  const t = performance.now(), cpu = process.cpuUsage()
  samples = 0
  await wait(30000)
  const cost = process.cpuUsage(cpu)
  const end = read()
  const seconds = (performance.now()-t)/1000
  if (pid !== monitor.child?.pid || !samples) throw Error('No stable worker')
  console.log({samples,seconds,cores:availableParallelism(), workerCpuSeconds:end.CPU-start.CPU,
    workerMiB:end.WorkingSet64/1048576, harnessCpuSeconds:(cost.user+cost.system)/1e6})
} finally { clearInterval(lease); monitor.stop() }
