# Run under PowerShell 7 in the recovered checkout.
param([Parameter(Mandatory)][int]$GamePid,
 [Parameter(Mandatory)][ValidateSet('closed','inactive','monitor','boost','minimized','control','adaptive','voice','recording','replay','combined','windows','cortex')][string]$Mode,
 [Parameter(Mandatory)][int]$Block,[int]$ApxRoot=0,[int]$Seconds=120,
 [Parameter(Mandatory)][string]$Scenario,[string]$PresentMon=$env:APX_PRESENTMON_PATH,[hashtable]$Competition)
$ErrorActionPreference='Stop'
if (!$PresentMon) {$PresentMon='C:\Program Files (x86)\RivaTuner Statistics Server\Plugins\Client\PresentMonDataProvider\PresentMon-2.3.1-x64.exe'}
if (!$Competition -and $Mode -notin 'closed','inactive','monitor','boost','minimized','control') {throw 'Use rig-competition.ps1'}
if ($Competition) {Assert-BenchmarkIsolation}
$sig=Get-AuthenticodeSignature -LiteralPath $PresentMon
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike 'CN=Intel Corporation,*') {throw 'Signed Intel PresentMon required'}
if ($Seconds -lt 15 -or $Seconds -gt 600 -or $Block -lt 1) {throw 'Invalid run limits'}
$game=Get-Process -Id $GamePid
$control=$game.ProcessName -eq 'RigTimingControl'
if ($Mode -eq 'control' -and !$control) {throw 'Control requires the timing probe'}
if ($Mode -in 'closed','windows','cortex','control') {
 if ($ApxRoot -or (Get-Process -Name APX,'APX GG','APX-GG',electron -ErrorAction SilentlyContinue)) {throw 'Check APX is fully closed'}
} else {
 $apx=Get-Process -Id $ApxRoot
 if ($apx.ProcessName -notmatch '^(APX([ .-]GG)?|electron)$') {throw 'Check APX root PID'}
}
if (!('RigClock' -as [type])) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RigClock {
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle,out long kernel,out long user);
 public static uint Focus(){uint p; GetWindowThreadProcessId(GetForegroundWindow(),out p);return p;}
 public static long[] Cpu(){long i,k,u; if(!GetSystemTimes(out i,out k,out u))throw new Exception();return new long[]{i,k+u};}
}
"@
}
$dir="docs/rig-validation-2026-12-12/run-$Block-$Mode"
if ($Competition) {
 if ($control) {throw 'Timing probes are not gameplay'}
 $dir=$Competition.path
} else {New-Item -ItemType Directory -Path $dir | Out-Null}
$prior=@{}
function Get-RigCost([int]$Root,$Rows,$Elapsed) {
 $ids=[Collections.Generic.HashSet[int]]::new()
 if ($Root) {[void]$ids.Add($Root)}
 do {
   $before=$ids.Count
   foreach ($row in $Rows) {if ($ids.Contains($row.ParentProcessId)) {[void]$ids.Add($row.ProcessId)}}
 } while ($ids.Count -gt $before)
 $ticks=0.0; $bytes=0.0
 foreach ($row in $Rows) {
   if (!$ids.Contains($row.ProcessId)) {continue}
   $key="$($row.ProcessId)-$($row.CreationDate.Ticks)"
   $total=[double]$row.KernelModeTime+[double]$row.UserModeTime
   if ($prior.ContainsKey($key)) {$ticks+=$total-$prior[$key]}
   $prior[$key]=$total
   $bytes+=$row.WorkingSetSize
 }
 @{cpuPct=100*$ticks/1e7/$Elapsed/[Environment]::ProcessorCount;workingMiB=$bytes/1MB;pids=@($ids)}
}
$meta=@{control=$control;game=$game.ProcessName;gamePid=$GamePid;mode=$Mode;block=$Block;scenario=$Scenario;seconds=$Seconds;apxPid=$ApxRoot;startPlan=(powercfg /getactivescheme);utc=[DateTime]::UtcNow}
if ($Competition) {
 $meta.apxFeed=$Competition.apxFeed
 $meta.gameMode=$Competition.gameMode
 $meta.provider=(Get-FileHash -Algorithm SHA256 -LiteralPath $PresentMon).Hash
 $meta.machine=$Competition.machine
 $meta.plan=$Competition.plan
 $meta.warmup=$Competition.warmup
 $meta.gameFileVersion=try {$game.FileVersionInfo.FileVersion} catch {$null}
 $meta.schema=1
}
$meta | ConvertTo-Json -Depth 8 | Set-Content "$dir/meta.json"
if (!$control) {Start-Sleep -Seconds 8}
if ($game.HasExited -or (!$control -and [RigClock]::Focus() -ne $GamePid)) {throw 'Game must be foreground'}
if ($Competition) {
 $until=[DateTime]::UtcNow.AddSeconds($Competition.warmup)
 while ([DateTime]::UtcNow -lt $until) {
  if ($game.HasExited -or [RigClock]::Focus() -ne $GamePid) {throw 'Warmup interrupted'}
  Start-Sleep -Milliseconds 100
 }
 Assert-BenchmarkIsolation
 if ((Read-BenchmarkPlan) -ne $meta.plan) {throw 'Plan changed during warmup'}
 $meta.captureStart=[DateTime]::UtcNow
}
$session="RigBench-$([guid]::NewGuid())"
$pm=Start-Process -FilePath $PresentMon -WindowStyle Hidden -ArgumentList @('--process_id',$GamePid,'--session_name',$session,'--output_stdout','--v1_metrics','--no_console_stats','--timed',$Seconds,'--terminate_after_timed') -RedirectStandardOutput "$dir/frames.csv" -RedirectStandardError "$dir/provider.txt" -PassThru
$clock=[Diagnostics.Stopwatch]::StartNew(); $prev=[RigClock]::Cpu(); $last=0
$reject=@(); $samples=@()
try {
 while (!$pm.HasExited -and $clock.Elapsed.TotalSeconds -lt ($Seconds+8)) {
   if ($game.HasExited) {$reject+='target exited'; break}
   if ($ApxRoot -and $apx.HasExited) {$reject+='APX exited'; break}
   if (!$control -and [RigClock]::Focus() -ne $GamePid) {$reject+='focus lost'; break}
   if ($clock.Elapsed.TotalSeconds -ge $samples.Count) {
     $rows=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,KernelModeTime,UserModeTime,WorkingSetSize,CreationDate
     $extra=@{}
     if ($Competition) {
       Assert-BenchmarkIsolation
       if ($ApxRoot -and $ApxRoot -notin $rows.ProcessId) {throw 'APX root unavailable'}
       if ($Competition.apxFeed -and $Competition.apxFeed -notin $rows.ProcessId) {throw 'APX feed exited'}
       $os=Get-CimInstance Win32_OperatingSystem -Property TotalVisibleMemorySize,FreePhysicalMemory
       $extra.ramMiB=($os.TotalVisibleMemorySize-$os.FreePhysicalMemory)/1024
       $gpu=$null
       $smi=Join-Path $env:SystemRoot 'System32/nvidia-smi.exe'
       if (Test-Path -LiteralPath $smi) {
         $gpu=& $smi --query-gpu=utilization.gpu,temperature.gpu,power.draw,memory.used --format=csv,noheader,nounits -i 0
         if ($LASTEXITCODE -ne 0) {$gpu=$null}
       }
     } else {$gpu=nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,power.draw --format=csv,noheader,nounits -i 0}
     $time=$clock.Elapsed.TotalSeconds
     $cpu=[RigClock]::Cpu()
     $hostPct=100*(1-($cpu[0]-$prev[0])/($cpu[1]-$prev[1]))
     if ($Competition -and $pm.Id -notin $rows.ProcessId) {break}
     $collectorRoot=if ($Competition) {$PID} else {$pm.Id}
     $samples+=@{extra=$extra;seconds=$time;hostCpuPct=$hostPct;gpuPctTempCPowerW=$gpu;apx=(Get-RigCost $ApxRoot $rows ($time-$last));collector=(Get-RigCost $collectorRoot $rows ($time-$last))}
     $last=$time; $prev=$cpu
   }
   Start-Sleep -Milliseconds 100
 }
} catch {
 $reject+='sampling interrupted'
 throw
} finally {
 if (!$pm.HasExited) {
   $reject+='collector timeout or interruption'
   $stop=Start-Process -FilePath $PresentMon -WindowStyle Hidden -ArgumentList @('--session_name',$session,'--terminate_existing_session') -PassThru
   if (!$stop.WaitForExit(5000)) {$stop.Kill()}
 }
 if (!$pm.WaitForExit(5000)) {$pm.Kill(); $reject+='owned collector did not exit'}
 $samples | ConvertTo-Json -Depth 6 | Set-Content "$dir/telemetry.json"
 $meta.endPlan=powercfg /getactivescheme
 if ($meta.endPlan -ne $meta.startPlan) {$reject+='plan changed'}
 if ($pm.ExitCode -ne 0 -or $clock.Elapsed.TotalSeconds -lt $Seconds) {$reject+='incomplete collector'}
 if ($Competition) {
   $meta.captureEnd=[DateTime]::UtcNow
   $meta.finalPlan=Read-BenchmarkPlan
   if ($meta.plan -ne $meta.finalPlan) {$reject+='power policy changed during collection'}
 }
 $meta.reject=$reject
 $meta | ConvertTo-Json -Depth 8 | Set-Content "$dir/meta.json"
}
if ($reject) {throw ($reject -join ', ')}
