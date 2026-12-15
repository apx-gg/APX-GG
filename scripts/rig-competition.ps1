# Read-only, independent collector. One invocation per stage, in PowerShell 7.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidateSet('prepare','capture','finish')][string]$Stage,
 [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]{1,48}$')][string]$Study,
 [Parameter(Mandatory)][ValidateRange(1,20)][int]$Block,
 [Parameter(Mandatory)][ValidateSet('closed','inactive','monitor','boost','adaptive','minimized','voice','recording','replay','combined','windows','cortex')][string]$Mode,
 [int]$GamePid,[int]$ApxRoot,[switch]$SelectCortex,[switch]$ConfirmIsolation,[switch]$IncludeApxFeed,
 [string]$PresentMon=$env:APX_PRESENTMON_PATH)
$ErrorActionPreference='Stop'
if ($PSVersionTable.PSVersion.Major -lt 7) {throw 'Requires PowerShell 7'}
$root=Join-Path $PSScriptRoot "../rig-benchmarks/$Study"
$path=Join-Path $root "run-$Block-$Mode"
$config=Get-Content -Raw -LiteralPath "$root/conditions.json" | ConvertFrom-Json
if ($Stage -ne 'finish') {
 & node --experimental-strip-types "$PSScriptRoot/rig-competition.mjs" validate $Study
 if ($LASTEXITCODE -ne 0 -or $Block -gt $config.blocks) {throw 'Invalid conditions or block'}
}
if ($Mode -notin @('closed',$config.candidate) -or $config.candidate -eq 'closed') {throw 'Mode does not match this study'}
if ($Mode -eq 'cortex' -and !$SelectCortex) {throw 'Select Cortex explicitly for each Cortex stage'}
function Read-BenchmarkPlan {
 $exe=Join-Path $env:SystemRoot 'System32/powercfg.exe'
 $line=& $exe /getactivescheme
 if ($LASTEXITCODE -or $line -notmatch '[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}') {throw 'Active plan unavailable'}
 $guid=$Matches[0]
 $policy=(& $exe /query $guid | Out-String)
 if ($LASTEXITCODE -or !$policy.Trim()) {throw 'Power policy unavailable'}
 return $guid.ToLowerInvariant()+'-'+[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($policy)))
}
function Read-GameMode {
 $key=Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\GameBar' -ErrorAction SilentlyContinue
 return [ordered]@{enabled=$key.AutoGameMode;allowed=$key.AllowAutoGameMode}
}
function Assert-BenchmarkIsolation {
 $apx=Get-Process -Name APX,'APX GG','APX-GG',electron,'APX*Helper*','APX*Worker*' -ErrorAction SilentlyContinue
 $cortex=Get-Process -Name 'RazerCortex*','CortexLauncher*','Razer Cortex*' -ErrorAction SilentlyContinue
 if ($Mode -in 'closed','windows','cortex' -and ($apx -or $ApxRoot)) {throw 'APX must be completely closed'}
 if ($Mode -ne 'cortex' -and $cortex) {throw 'Quit Cortex before this run'}
 if ($Stage -eq 'capture') {
  $expected=if ($Mode -eq 'windows') {1} else {0}
  $actual=Read-GameMode
  if ($null -ne $actual.enabled -and $actual.enabled -ne $expected) {throw 'Windows Game Mode does not match isolation requirements'}
  if ($expected -and $actual.allowed -eq 0) {throw 'Windows Game Mode disabled'}
 }
 if ($Mode -eq 'cortex' -and $Stage -eq 'capture' -and !($cortex | Where-Object {$_.Path -and $_.Company -match 'Razer'})) {throw 'Running Razer Cortex installation not confirmed'}
}
function Read-BenchmarkMachine {
 $video=@(Get-CimInstance Win32_VideoController | Sort-Object Name | Select-Object Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate)
 $cpu=@(Get-CimInstance Win32_Processor | ForEach-Object {$_.Name.Trim()})
 $ram=(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
 if (!$cpu.Count -or !$ram -or !$video.Count -or ($video | Where-Object {!$_.DriverVersion})) {throw 'Incomplete machine identity'}
 [ordered]@{cpu=$cpu;ram=$ram;video=$video;os=[Environment]::OSVersion.VersionString}
}
$Mode=$Mode.ToLowerInvariant()
if ($Stage -eq 'finish') {
 if (Test-Path "$path/after.json") {throw 'Post-run observation already saved'}
 $post=@{utc=[DateTime]::UtcNow;plan=Read-BenchmarkPlan;machine=Read-BenchmarkMachine}
 $post | ConvertTo-Json -Depth 8 | Set-Content "$path/after.json"
 $before=Get-Content -Raw "$path/before.json" | ConvertFrom-Json
 if ($post.plan -ne $before.plan) {throw 'Power configuration differs. Preserve this result and inspect restoration. No changes made.'}
 return
}
Assert-BenchmarkIsolation
if ($Stage -eq 'prepare') {
 if (Test-Path $path) {throw 'Existing run preserved. Use a new block.'}
 $pre=@{utc=[DateTime]::UtcNow;plan=Read-BenchmarkPlan;machine=Read-BenchmarkMachine;conditions=$config}
 New-Item -ItemType Directory -Path $path | Out-Null
 $pre | ConvertTo-Json -Depth 8 | Set-Content "$path/before.json"
 @{gameplayOnly=$false;modeVerified=$false;settingsMatched=$false;noOtherEngine=$false;foregroundConfirmed=$false;restorationChecked=$false;
   actions='';windowsGameMode=$null;approved=$false;verified=$false;continuity=@{voice='unknown';recording='unknown';replay='unknown';finalization='unknown';notifications='unknown';recovery='unknown'};
   droppedFrames=$null;dropSource='';notes=''} | ConvertTo-Json | Set-Content "$path/review.json"
 return
}
if (!$ConfirmIsolation) {throw 'Verify the intended mode, competing engines off and no unrelated PresentMon before capture. Then supply -ConfirmIsolation.'}
if (!(Test-Path "$path/before.json") -or (Test-Path "$path/meta.json") -or (Test-Path "$path/after.json")) {throw 'Prepare a new run first'}
if (!$GamePid -or $config.warmup -lt 5 -or $config.warmup -gt 180 -or $config.seconds -lt 30 -or $config.seconds -gt 300) {throw 'Check game PID, duration and warmup'}
$feeds=@(Get-CimInstance Win32_Process -Filter "Name LIKE 'PresentMon%'" -Property ProcessId,ParentProcessId,CommandLine,Name)
if ($IncludeApxFeed) {
 if ($Mode -notin 'boost','adaptive','monitor' -or !$ApxRoot -or $feeds.Count -ne 1 -or $feeds[0].ParentProcessId -ne $ApxRoot -or
  $feeds[0].CommandLine -notmatch "--process_id +$GamePid +--session_name +APX-") {throw 'No exclusive APX-owned game feed'}
} elseif ($feeds.Count) {throw 'Close other PresentMon sessions or explicitly identify the APX-owned feed'}
if ($Mode -eq 'adaptive' -and !$IncludeApxFeed) {throw 'Adaptive validation requires its own active APX feed'}
$before=Get-Content -Raw "$path/before.json" | ConvertFrom-Json
if (($before.conditions | ConvertTo-Json -Depth 8 -Compress) -ne ($config | ConvertTo-Json -Depth 8 -Compress)) {throw 'Conditions changed after preparation'}
$machine=Read-BenchmarkMachine
$plan=Read-BenchmarkPlan
if ($Mode -notin 'boost','adaptive','cortex' -and $plan -ne $before.plan) {throw 'Unexpected power plan change'}
$studyData=@{path=$path;apxFeed=if ($IncludeApxFeed) {$feeds[0].ProcessId} else {0};gameMode=Read-GameMode;warmup=[int]$config.warmup;machine=$machine;plan=$plan}
& "$PSScriptRoot/rig-benchmark.ps1" -GamePid $GamePid -Mode $Mode -Block $Block -ApxRoot $ApxRoot -Seconds $config.seconds -Scenario $config.scenario -PresentMon $PresentMon -Competition $studyData

