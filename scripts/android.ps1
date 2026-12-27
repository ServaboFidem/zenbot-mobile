# Builds and launches zenbot-mobile on Android from the repo root.
# Uses JDK 17 when available to avoid JDK 21's multi-processor-group stderr warning that trips AGP Prefab on >64-CPU Windows hosts.
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

# Ensure the pinned sherpa-onnx Android AAR is present for modules/voice-input.
node scripts/fetch-sherpa-onnx.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Prefer JDK 17 if installed (avoids OpenJDK 21 UseAllWindowsProcessorGroups stderr warning in Prefab).
$jdkCandidates = @(
  (Get-ChildItem "$env:USERPROFILE\.gradle\jdks\eclipse_adoptium-17*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending),
  (Get-ChildItem "C:\Program Files\Eclipse Adoptium\jdk-17*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending),
  (Get-ChildItem "C:\Program Files\Java\jdk-17*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending)
) | Where-Object { $_ -and (Test-Path (Join-Path $_.FullName "bin\java.exe")) }

if ($jdkCandidates.Count -gt 0) {
  $env:JAVA_HOME = $jdkCandidates[0].FullName
  Write-Host "Using JAVA_HOME=$env:JAVA_HOME"
} else {
  Write-Warning "JDK 17 not found; falling back to current JAVA_HOME ($env:JAVA_HOME)."
}

npx expo run:android @ExtraArgs
exit $LASTEXITCODE
