param(
  [Parameter(Mandatory = $true)][string]$OutputDirectory,
  [Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$')][string]$Version,
  [Parameter(Mandatory = $true)][ValidateSet('development', 'production')][string]$Mode
)

$ErrorActionPreference = 'Stop'
$bootstrapperDirectory = $PSScriptRoot
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $bootstrapperDirectory '..\..'))
$sourcePath = Join-Path $bootstrapperDirectory 'APXInstaller.cs'
$markPath = Join-Path $bootstrapperDirectory 'APXInstaller.Mark.png'
$iconPath = Join-Path $bootstrapperDirectory 'APXInstaller.ico'
if (-not (Test-Path -LiteralPath $markPath -PathType Leaf)) { $markPath = Join-Path $repoRoot 'src\assets\apx-mark.png' }
if (-not (Test-Path -LiteralPath $iconPath -PathType Leaf)) { $iconPath = Join-Path $repoRoot 'public\favicon.ico' }
$outputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
$engineSuffix = if ($Mode -eq 'production') { 'engine' } else { 'unsigned-development-engine' }
$engineName = "APX-$Version-win-x64-$engineSuffix.exe"
$enginePath = Join-Path $outputDirectory $engineName
$installerSuffix = if ($Mode -eq 'production') { '' } else { '-unsigned-development' }
$installerPath = Join-Path $outputDirectory "APX-$Version-win-x64$installerSuffix.exe"

foreach ($requiredPath in @($sourcePath, $markPath, $iconPath, $enginePath)) {
  if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) { throw "Required APX installer input is missing: $requiredPath" }
}
if (-not (Test-Path -LiteralPath $outputDirectory -PathType Container)) { throw 'The APX installer output folder does not exist.' }

$frameworkRoot = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $frameworkRoot 'csc.exe'
$referenceArguments = @()
foreach ($reference in @('PresentationCore.dll', 'PresentationFramework.dll', 'WindowsBase.dll', 'System.Xaml.dll', 'System.Windows.Forms.dll')) {
  $referencePath = Join-Path $frameworkRoot $reference
  if (-not (Test-Path -LiteralPath $referencePath -PathType Leaf)) {
    $referencePath = Join-Path (Join-Path $frameworkRoot 'WPF') $reference
  }
  if (-not (Test-Path -LiteralPath $referencePath -PathType Leaf)) {
    throw ".NET Framework WPF reference is missing: $reference"
  }
  $referenceArguments += "/reference:$referencePath"
}
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The built-in .NET Framework C# compiler is unavailable.' }

$versionParts = $Version.Split('-')[0].Split('+')[0].Split('.')
while ($versionParts.Count -lt 3) { $versionParts += '0' }
$fileVersion = "$($versionParts[0]).$($versionParts[1]).$($versionParts[2]).0"
$assemblyInfoPath = Join-Path $env:TEMP ('APXInstaller-AssemblyInfo-' + [guid]::NewGuid().ToString('N') + '.cs')
$versionPath = Join-Path $env:TEMP ('APXInstaller-Version-' + [guid]::NewGuid().ToString('N') + '.txt')
$hashPath = Join-Path $env:TEMP ('APXInstaller-EngineHash-' + [guid]::NewGuid().ToString('N') + '.txt')
$engineStream = [System.IO.File]::OpenRead($enginePath)
$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
  $engineHash = [System.BitConverter]::ToString($sha256.ComputeHash($engineStream)).Replace('-', '').ToLowerInvariant()
} finally {
  $sha256.Dispose()
  $engineStream.Dispose()
}
$utf8 = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText($assemblyInfoPath, @"
using System.Reflection;
[assembly: AssemblyTitle("APX")]
[assembly: AssemblyDescription("APX Desktop installer")]
[assembly: AssemblyCompany("APX")]
[assembly: AssemblyProduct("APX")]
[assembly: AssemblyCopyright("Copyright APX")]
[assembly: AssemblyVersion("$fileVersion")]
[assembly: AssemblyFileVersion("$fileVersion")]
"@, $utf8)
[System.IO.File]::WriteAllText($versionPath, $Version, $utf8)
[System.IO.File]::WriteAllText($hashPath, $engineHash, $utf8)

$outputName = [System.IO.Path]::GetFileName($installerPath)
$arguments = @(
  '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001',
  "/out:$installerPath", "/win32icon:$iconPath",
  $referenceArguments
)
$arguments += @(
  "/resource:$enginePath,APXInstaller.Engine",
  "/resource:$markPath,APXInstaller.Mark",
  "/resource:$versionPath,APXInstaller.Version",
  "/resource:$hashPath,APXInstaller.EngineSha256",
  $sourcePath, $assemblyInfoPath
)

try {
  & $compiler @arguments
  if ($LASTEXITCODE -ne 0) { throw "Native APX installer compilation failed with exit code $LASTEXITCODE." }
  if (-not (Test-Path -LiteralPath $installerPath -PathType Leaf)) { throw 'The native APX installer executable was not produced.' }
  $output = Get-Item -LiteralPath $installerPath
  if ($output.Length -le (Get-Item -LiteralPath $enginePath).Length) { throw 'The native installer does not contain the full NSIS engine payload.' }
  if ($Mode -eq 'production') {
    $signer = Join-Path $bootstrapperDirectory '..\..\scripts\sign-windows-bootstrapper.mjs'
    & node $signer $installerPath
    if ($LASTEXITCODE -ne 0) { throw 'The native APX bootstrapper signing step failed.' }
  }
  Write-Host "Built native APX installer: $installerPath"
  Write-Host "Embedded NSIS engine: $engineName"
  Write-Host "Runtime requirement: Windows .NET Framework 4.8 (already included on supported Windows 10 and Windows 11 releases)."
} finally {
  Remove-Item -LiteralPath $assemblyInfoPath, $versionPath, $hashPath -Force -ErrorAction SilentlyContinue
}
