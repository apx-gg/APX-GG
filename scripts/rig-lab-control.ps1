# Baseline-only self-test. Uses a private Electron copy and a hidden D3D control.
param([switch]$WaitForSessionEnd,[switch]$AdaptiveNoConsent)
$ErrorActionPreference='Stop'
$root=(Resolve-Path build/rig-validation).Path
$dir=Join-Path $root ("lab-"+[guid]::NewGuid())
$profile=Join-Path $dir 'data'
$desktop=Join-Path $dir 'desktop'
New-Item -ItemType Directory -Path $profile | Out-Null
Copy-Item -LiteralPath electron-dist -Destination $desktop -Recurse
$entry=Join-Path $desktop 'main.cjs'
$code=Get-Content $entry -Raw
if (!$code.Contains('await createSplash();') -or !$code.Contains('mainWindow.show();')) {throw 'Unexpected build'}
$code=$code.Replace('await createSplash();','').Replace('mainWindow.show();','mainWindow.hide();')
$code+=@"
const rigProbe = setInterval(async()=>{
  if (!rigGameBoost.snapshot().sessions.some(s=>!s.endedAt)) return;
  clearInterval(rigProbe);
  try {
    if ($([int]$AdaptiveNoConsent.IsPresent)) {
      if (rigGameBoost.snapshot().grants.length) throw Error('Unexpected saved authorization')
      await rigGameBoost.control({mode:'Adaptive'})
    }
    const request={profileId:'timing-control',plan:null,duration:30,warmup:5};
    const samples=[];
    const timer=setInterval(()=>{
      const {phase,progress}=rigLab.snapshot();
      if(progress)samples.push({phase,...progress});
    },1000);
    try { await rigLab.command(request,async()=>request.plan===null); }
    finally {
      clearInterval(timer);
      require('node:fs').writeFileSync(require('node:path').join(require('electron').app.getPath('userData'),'progress.json'),JSON.stringify(samples,null,2));
    }
    const run=rigLab.snapshot().runs.at(-1);
    if(run?.status==='review') await rigLab.command({review:run.id,accept:false},async()=>false);
    if ($([int]$WaitForSessionEnd.IsPresent)) {
      while(rigGameBoost.snapshot().sessions.some(s=>!s.endedAt))await new Promise(resolve=>setTimeout(resolve,500))
      await rigGameBoost.persist()
      await rigReceipts.flush()
    }
  } catch(e){ console.error('Lab probe failed',e) }
  finally { require('electron').app.quit() }
},1000);
setTimeout(()=>require('electron').app.quit(),115000);
"@
Set-Content -LiteralPath $entry -Value $code -Encoding utf8
'{"rigGameProfiles":[{"id":"timing-control","name":"Timing control","executableNames":["RigTimingControl"],"performanceGoal":"balanced","preset":"balanced","allowPlan":false,"autoBoostApproved":false,"target":60,"collectFrames":true,"conditions":{"version":"control-1","graphics":"320x240 DXGI","cap":"interval zero","scenario":"Hidden D3D11 control"}}]}' | Set-Content "$profile/studio-settings.json"
if(Get-Process -Name RigTimingControl,electron -ErrorAction SilentlyContinue){throw 'Another control or desktop is running'}
Write-Output $dir
$proc=Start-Process -WindowStyle Hidden -FilePath .\node_modules\electron\dist\electron.exe -ArgumentList @("--user-data-dir=$profile",$desktop,'--enable-logging=stderr') -PassThru -RedirectStandardError "$dir/stderr.txt" -RedirectStandardOutput "$dir/stdout.txt"
Start-Sleep -Seconds 5
if ($proc.HasExited -or !(Test-Path "$profile/rig-game-sessions.json")) {throw 'Isolated startup failed'}
$probe=Start-Process -WindowStyle Hidden -FilePath "$root/RigTimingControl.exe" -ArgumentList '--lab' -PassThru -RedirectStandardOutput "$dir/qpc.csv"
if(!$proc.WaitForExit(125000)){throw 'Desktop timeout'}
Get-Content "$dir/stderr.txt" -Tail 5
$run=(Get-Content "$profile/rig-lab.json" -Raw | ConvertFrom-Json).runs[0]
$run | Select-Object pid,status,restoration,detail,@{n='frames';e={$_.frames.count}},@{n='seconds';e={$_.frames.seconds}},@{n='samples';e={$_.samples.Count}} | Format-List
$probe.WaitForExit()
$receipts=(Get-Content "$profile/rig-performance-receipts.json" -Raw | ConvertFrom-Json).items
$gameReceipt=$receipts | Where-Object source -eq 'Gameplay'
$labReceipt=$receipts | Where-Object source -eq 'Lab'
if(!$gameReceipt -or !$labReceipt -or $labReceipt.session -ne $gameReceipt.session -or $labReceipt.state -ne 'rejected'){throw 'Missing or unlinked receipts'}
if($WaitForSessionEnd -and $gameReceipt.state -ne 'completed'){throw 'Missing natural session exit'}
$receipts | Select-Object source,state,partial,restoration | Format-Table
$journal=Get-Content "$profile/rig-game-sessions.json" -Raw | ConvertFrom-Json
$expectedMode=if($AdaptiveNoConsent){'Adaptive'}else{'Observe'}
if($journal.engine.mode -ne $expectedMode -or $journal.grants.Count -or !$gameReceipt.decisions.Count -or $gameReceipt.actions.Count -or $gameReceipt.decisions.Where({$_.authorized}).Count){throw 'Unexpected engine action or missing decisions'}
$gameReceipt.decisions | Select-Object mode,phase,reason | Format-Table -Wrap
$measured=@((Get-Content "$profile/progress.json" -Raw | ConvertFrom-Json) | Where-Object { $_.phase -eq 'Measuring' -and $_.frames -gt 0 })
if ($measured.Count -lt 2 -or $measured[0].frames -ge $measured[-1].frames -or $measured[0].seconds -ge $measured[-1].seconds) {throw 'No advancing measured progress'}
$measured[0],$measured[-1] | Format-Table phase,frames,seconds,samples
if ($run.status -ne 'rejected' -or $run.pid -ne $probe.Id -or $run.transaction) {throw 'Baseline control did not reach review safely'}
