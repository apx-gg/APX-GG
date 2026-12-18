# Synthetic overhead only. Build the renderer, Electron and control before use.
param([int]$FirstBlock=2,[switch]$MonitorOnly,[switch]$BeforeSplit)
$ErrorActionPreference='Stop'
$dir=(Resolve-Path build/rig-validation).Path
$desktop=Join-Path $dir "desktop-$FirstBlock"
$source=if ($BeforeSplit) {Join-Path $dir 'pre-adv008'} else {'electron-dist'}
Copy-Item -LiteralPath $source -Destination $desktop -Recurse
$entry=Join-Path $desktop 'main.cjs'
$code=Get-Content $entry -Raw
if (!$code.Contains('await createSplash();') -or !$code.Contains('mainWindow.show();')) {throw 'Unexpected desktop build'}
$code=$code.Replace('await createSplash();','').Replace('mainWindow.show();','mainWindow.hide();')
$code+=@"
const benchMarker = require('node:path').join(require('electron').app.getPath('userData'),'finish');
const benchWatch = setInterval(() => {
  if (require('node:fs').existsSync(benchMarker)) require('electron').app.quit();
}, 500);
setTimeout(() => require('electron').app.quit(), 55000);
"@
Set-Content -LiteralPath $entry -Value $code -Encoding utf8
$blocks=if ($MonitorOnly) {@($FirstBlock)} else {@($FirstBlock,($FirstBlock+1))}
foreach ($block in $blocks) {
 $modes=@('closed','inactive','monitor')
 if ($MonitorOnly) {$modes=@('monitor')}
 if ($block -ne $FirstBlock) {[array]::Reverse($modes)}
 foreach ($mode in $modes) {
  $name="$block-$mode"
  $root=0
  $profile=Join-Path $dir "profile-$name"
  if ($mode -ne 'closed') {
    New-Item -ItemType Directory -Path $profile | Out-Null
    if ($mode -eq 'monitor') {
      '{"rigGameProfiles":[{"id":"timing-control","name":"Timing control","executableNames":["RigTimingControl"],"performanceGoal":"balanced","preset":"balanced","allowPlan":false,"autoBoostApproved":true}]}' | Set-Content "$profile/studio-settings.json"
    }
    $proc=Start-Process -WindowStyle Hidden -FilePath .\node_modules\electron\dist\electron.exe -ArgumentList @("--user-data-dir=$profile",$desktop,'--enable-logging=stderr') -PassThru -RedirectStandardError "$dir/$name.err" -RedirectStandardOutput "$dir/$name.log"
    $root=$proc.Id
    Start-Sleep -Seconds 8
    if ($proc.HasExited -or !(Test-Path "$profile/rig-game-sessions.json")) {throw 'APX did not start in isolation'}
  }
  try {
    $out="docs/rig-validation-2026-12-12/$name-qpc.csv"
    if (Test-Path $out) {throw 'Run already exists'}
    $probe=Start-Process -WindowStyle Hidden -FilePath "$dir/RigTimingControl.exe" -PassThru -RedirectStandardOutput $out
    Start-Sleep -Milliseconds 4500
    ./scripts/rig-benchmark.ps1 -GamePid $probe.Id -Mode $mode -Block $block -ApxRoot $root -Seconds 16 -Scenario 'Hidden DXGI control, 320x240, interval 0'
    $probe.WaitForExit()
    Start-Sleep -Seconds 2
  } finally {
    if ($root) {
      New-Item -ItemType File -Path "$profile/finish" | Out-Null
      if (!$proc.WaitForExit(10000)) {throw 'APX still running'}
      Copy-Item "$profile/rig-game-sessions.json" "docs/rig-validation-2026-12-12/run-$name/session.json"
    }
  }
  Write-Output "Completed $name"
 }
}
