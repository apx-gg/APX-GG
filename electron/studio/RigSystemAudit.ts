import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { SystemConfigurationSnapshot } from '../../src/rig/systemAudit.js'
import { normalizeSystemConfigurationSnapshot } from '../../src/rig/systemAudit.js'

const run = promisify(execFile)
const auditScript = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
function Field($value, $status='available', $detail=$null) { @{ status=$status; value=$value; detail=$detail } }
function RegValue($path, $name) { try { (Get-ItemProperty -Path $path -Name $name -ErrorAction Stop).$name } catch { $null } }
$gameMode = RegValue 'HKCU:\\Software\\Microsoft\\GameBar' 'AutoGameMode'
$autoGameMode = RegValue 'HKCU:\\Software\\Microsoft\\GameBar' 'AllowAutoGameMode'
$gameCapture = RegValue 'HKCU:\\System\\GameConfigStore' 'GameDVR_Enabled'
$dvr = RegValue 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR' 'AppCaptureEnabled'
$hags = RegValue 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' 'HwSchMode'
$powerText = (& powercfg /list 2>$null | Out-String)
$powerPlans = @([regex]::Matches($powerText, '([0-9a-fA-F-]{36})\\s+\\(([^)]+)\\)(\\s+\\*)?') | ForEach-Object { @{ guid=$_.Groups[1].Value; name=$_.Groups[2].Value; active=([bool]$_.Groups[3].Success) } })
$graphics = @()
try { $gpath='HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences'; $g=Get-ItemProperty -Path $gpath -ErrorAction Stop; foreach($p in $g.PSObject.Properties){ if($p.Name -notmatch '^PS' -and ($p.Name -match '\\.(exe|appx)$' -or $p.Name -match '!')){ $graphics += @{ application=$p.Name; preference=[string]$p.Value } } } } catch {}
$startup=@()
try { $startup += @(Get-CimInstance Win32_StartupCommand -ErrorAction Stop | ForEach-Object { @{ name=[string]$_.Name; publisher=$null; location=[string]$_.Location; command=[string]$_.Command; user=[string]$_.User; enabled=$null } }) } catch {}
$page=@(); $auto=$null; $cur=$null; $peak=$null
try { $cs=Get-CimInstance Win32_ComputerSystem -ErrorAction Stop; $auto=[bool]$cs.AutomaticManagedPagefile; $page=@(Get-CimInstance Win32_PageFileUsage -ErrorAction Stop); if($page.Count){ $cur=($page | Measure-Object -Property CurrentUsage -Sum).Sum * 1MB; $peak=($page | Measure-Object -Property PeakUsage -Sum).Sum * 1MB } } catch {}
$restart=$false
try { $restart=(Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending' -ErrorAction Stop) -or (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired' -ErrorAction Stop); $sessionManager=Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue; if($sessionManager.PendingFileRenameOperations){$restart=$true} } catch { $restart=$null }
$recorders=@('obs64','obs32','Streamlabs OBS','XSplit.Core','Medal','Outplayed','Action','Bandicam','ShareX')
$running=@(Get-Process -ErrorAction SilentlyContinue | Where-Object { $recorders -contains $_.ProcessName } | ForEach-Object { $_.ProcessName })
$os=Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
$computer=Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
$memPressure=$null; if($os -and $os.TotalVisibleMemorySize -gt 0){ $memPressure=[math]::Round(100 * (1 - ($os.FreePhysicalMemory / $os.TotalVisibleMemorySize)),1) }
$gpu=@(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { @{name=$_.Name;driverVersion=$_.DriverVersion} })
$cpuProc=Get-Process -Id $PID -ErrorAction SilentlyContinue
$cpuPct=$null; $mem=$null; if($cpuProc){$mem=$cpuProc.WorkingSet64; $cpuPct=0}
$powerSource='unknown'
try {
 Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
 switch ([Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()) {
  'Online' { $powerSource='ac' }
  'Offline' { $powerSource='battery' }
 }
} catch {}
$out=@{
 gameMode=(Field $(if($null -eq $gameMode -and $null -eq $autoGameMode){$null}else{@{enabled=if($null -eq $gameMode){$null}else{[bool]$gameMode};autoGameMode=if($null -eq $autoGameMode){$null}else{[bool]$autoGameMode}}}) $(if($null -eq $gameMode -and $null -eq $autoGameMode){'not-configured'}else{'available'}))
 gpuScheduling=(Field $(if($hags -eq 2){'enabled'}elseif($hags -eq 1){'disabled'}else{'not-configured'}) $(if($null -eq $hags){'not-configured'}else{'available'}))
 backgroundRecording=(Field @{enabled=if($null -eq $dvr){$null}else{[bool]$dvr};gameDvrEnabled=if($null -eq $gameCapture){$null}else{[bool]$gameCapture}} $(if($null -eq $dvr -and $null -eq $gameCapture){'not-configured'}else{'available'}))
 activePowerPlan=(Field ($powerPlans | Where-Object active | Select-Object -First 1) $(if($powerPlans.Count){if($powerPlans | Where-Object active){'available'}else{'unavailable'}}else{'unavailable'}))
 availablePowerPlans=(Field $powerPlans $(if($powerPlans.Count){'available'}else{'unavailable'}))
 graphicsPreferences=(Field $graphics 'available')
 gpuDrivers=(Field $gpu $(if($gpu.Count){'available'}else{'unavailable'}))
 supportedDisplayModes=(Field $null 'unsupported' 'Supported refresh modes are not yet exposed by the shared display provider.')
 startupApplications=(Field $startup $(if($startup.Count){'available'}else{'unavailable'}))
 virtualMemory=(Field @{automaticManaged=$auto;configuredPageFiles=$page.Count;currentUsageBytes=$cur;peakUsageBytes=$peak} $(if($null -eq $auto){'unavailable'}else{'available'}))
 memoryPressurePercent=(Field $memPressure $(if($null -eq $memPressure){'unavailable'}else{'available'}))
 backgroundResources=(Field @{apxCpuPercent=$cpuPct;apxWorkingSetBytes=$mem;sampleIntervalMs=$null} 'unavailable' 'Process utilization requires two timed samples; current audit reports no fabricated utilization.')
 storageContention=(Field @{readBytesPerSecond=$null;writeBytesPerSecond=$null;activePercent=$null} 'unavailable' 'Live storage counters are supplied by the shared Rig telemetry service.')
 concurrentRecordingApplications=(Field $running 'available')
 pendingSystemRestart=(Field $restart $(if($null -eq $restart){'unavailable'}else{'available'}))
 powerSource=(Field $powerSource $(if($computer -and $null -ne $powerSource){'available'}else{'unavailable'}))
}
$out | ConvertTo-Json -Depth 6 -Compress
`

export class RigSystemAudit {
  private previous: SystemConfigurationSnapshot | null = null

  async scan(displays: { label: string; width: number; height: number; refreshRate: number; primary: boolean }[], memoryUsedBytes: number | null,
    cpuPercent: number | null, storage: { read: number | null; write: number | null; active: number | null }): Promise<SystemConfigurationSnapshot> {
    if (process.platform !== 'win32' || !process.env.SystemRoot) {
      const snapshot = normalizeSystemConfigurationSnapshot({}, Date.now(), this.previous)
      for (const key of Object.keys(snapshot) as (keyof SystemConfigurationSnapshot)[]) {
        if (key === 'schemaVersion' || key === 'scannedAt' || key === 'previousScanAt' || key === 'changedSections') continue
        const field = snapshot[key]
        if (typeof field === 'object' && field && 'status' in field) {
          (field as { status: string; detail: string | null }).status = 'unsupported'
          ;(field as { status: string; detail: string | null }).detail = 'Read-only Windows configuration scanning is supported in the Windows desktop app.'
        }
      }
      snapshot.changedSections = []
      return snapshot
    }
    try {
      const executable = `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
      const { stdout } = await run(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', auditScript],
        { timeout: 15000, windowsHide: true, maxBuffer: 512 * 1024 })
      const raw = JSON.parse(stdout) as Record<string, unknown>
      const rawDisplays = displays.map(display => ({ label: display.label, resolution: `${display.width}x${display.height}`, refreshRateHz: display.refreshRate || null, primary: display.primary }))
      raw.activeDisplays = { status: rawDisplays.length ? 'available' : 'unavailable', value: rawDisplays, detail: null }
      const snapshot = normalizeSystemConfigurationSnapshot(raw, Date.now(), this.previous)
      snapshot.backgroundResources = normalizeSystemConfigurationSnapshot({ backgroundResources: { status: 'available', value: {
        apxCpuPercent: cpuPercent, apxWorkingSetBytes: memoryUsedBytes, sampleIntervalMs: null,
      } } }).backgroundResources
      snapshot.storageContention = normalizeSystemConfigurationSnapshot({ storageContention: { status: [storage.read, storage.write, storage.active].some(value => value != null) ? 'available' : 'unavailable', value: storage, detail: null } }).storageContention
      this.previous = snapshot
      return snapshot
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 300) : 'Windows configuration scan failed.'
      const status = error instanceof Error && /access denied|eacces/i.test(error.message) ? 'inaccessible' : 'unavailable'
      const snapshot = normalizeSystemConfigurationSnapshot({}, Date.now(), this.previous)
      for (const key of Object.keys(snapshot) as (keyof SystemConfigurationSnapshot)[]) {
        if (key === 'schemaVersion' || key === 'scannedAt' || key === 'previousScanAt' || key === 'changedSections') continue
        const field = snapshot[key]
        if (typeof field === 'object' && field && 'status' in field) {
          (field as { status: string; detail: string | null }).status = status
          ;(field as { status: string; detail: string | null }).detail = detail
        }
      }
      snapshot.changedSections = []
      return snapshot
    }
  }
}
