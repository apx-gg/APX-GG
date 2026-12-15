param(
  [Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$')][string]$Version,
  [Parameter(Mandatory = $true)][string]$ExpectedPublisher,
  [Parameter(Mandatory = $true)][string]$SignToolPath,
  [string]$ArtifactDirectory = 'release'
)

$ErrorActionPreference = 'Stop'
$expectedFiles = @(
  @{ Path = (Join-Path $ArtifactDirectory "win-unpacked\APX.exe"); Name = 'APX.exe' },
  @{ Path = (Join-Path $ArtifactDirectory "APX-$Version-win-x64.exe"); Name = "APX-$Version-win-x64.exe" },
  @{ Path = (Join-Path $ArtifactDirectory "APX-$Version-win-x64-engine.exe"); Name = "APX-$Version-win-x64-engine.exe" },
  @{ Path = (Join-Path $ArtifactDirectory "APX-$Version-win-x64-engine.__uninstaller.exe"); Name = "APX-$Version-win-x64-engine.__uninstaller.exe" }
)
$verifiedFiles = @()

if (-not (Test-Path -LiteralPath $SignToolPath -PathType Leaf)) { throw 'The Windows SDK SignTool was not found.' }
if ([string]::IsNullOrWhiteSpace($ExpectedPublisher)) { throw 'The verified publisher subject is required.' }

foreach ($artifact in $expectedFiles) {
  $path = $artifact.Path
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required APX executable is missing: $($artifact.Name)" }

  $signature = Get-AuthenticodeSignature -LiteralPath $path
  if ($signature.Status -ne [System.Management.Automation.SignatureStatus]::Valid) {
    throw "Authenticode verification failed for $($artifact.Name): $($signature.Status)"
  }
  if ($signature.SignerCertificate.Subject -cne $ExpectedPublisher) {
    throw "Unexpected signing publisher on $($artifact.Name). Expected the configured certificate subject."
  }
  if ($null -eq $signature.TimeStamperCertificate) {
    throw "A trusted timestamp is missing from $($artifact.Name)."
  }

  $verifyOutput = & $SignToolPath verify /pa /all /v $path 2>&1
  $verifyExit = $LASTEXITCODE
  $verifyOutput | ForEach-Object { Write-Host $_ }
  if ($verifyExit -ne 0) { throw "SignTool verification failed for $($artifact.Name)." }
  $verifiedFiles += @{
    name = $artifact.Name
    sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    publisher = $signature.SignerCertificate.Subject
    timestamped = $true
  }
  Write-Host "Verified publisher, Authenticode signature, and timestamp: $($artifact.Name)"
}

$attestation = @{
  verified = $true
  timestamped = $true
  version = $Version
  publisher = $ExpectedPublisher
  files = $verifiedFiles
}
$attestationPath = Join-Path $ArtifactDirectory 'signature-verification.json'
[System.IO.File]::WriteAllText($attestationPath, ($attestation | ConvertTo-Json -Depth 4), [System.Text.UTF8Encoding]::new($false))
Write-Host "Wrote signature-verification attestation: $attestationPath"
