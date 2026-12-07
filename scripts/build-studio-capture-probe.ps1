param([string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (!(Test-Path -LiteralPath $vswhere)) { throw 'Install Visual Studio with the C++ desktop workload and Windows SDK.' }
$install = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$install) { throw 'Visual Studio C++ desktop tools were not found.' }
$environment = Join-Path $install 'VC\Auxiliary\Build\vcvars64.bat'
$source = Join-Path $repo 'windows\capture\StudioCaptureProbe.cpp'
$output = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $repo 'release\studio-capture-probe' }
New-Item -Path $output -ItemType Directory -Force | Out-Null
$exe = Join-Path $output 'StudioCaptureProbe.exe'
$encodeSource = Join-Path $repo 'windows\capture\StudioCaptureEncodeTest.cpp'
$offlineSource = Join-Path $repo 'windows\capture\StudioOfflineExport.cpp'
$windowSource = Join-Path $repo 'windows\capture\StudioCaptureWindow.cpp'
$audioSource = Join-Path $repo 'windows\capture\StudioCaptureAudio.cpp'
$compile = 'call "{0}" >nul && cl /nologo /std:c++20 /EHsc /W4 /WX /O2 /MT /Fo"{1}\\" /Fe"{2}" "{3}" "{4}" "{5}" "{6}" "{7}" d3d11.lib dxgi.lib mfplat.lib mfreadwrite.lib mfuuid.lib ole32.lib windowsapp.lib user32.lib gdi32.lib' -f $environment, $output, $exe, $source, $encodeSource, $offlineSource, $windowSource, $audioSource
& $env:ComSpec /d /c $compile
if ($LASTEXITCODE -ne 0) { throw 'Studio native capture probe compilation failed.' }
Write-Output $exe
