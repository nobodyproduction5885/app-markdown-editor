# App-owned local launcher. It never installs dependencies, touches Git,
# regenerates locks, changes machine settings, or starts a background service.
[CmdletBinding()]
param([ValidateSet('Desktop','Web')][string]$Mode = 'Desktop')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

if (-not $IsWindows) { throw 'Run this application launcher on Windows 11.' }
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Repo

$Node = (Get-Command node -ErrorAction Stop).Source
$Pnpm = (Get-Command pnpm -ErrorAction Stop).Source
$Version = [version]((& $Node --version).TrimStart('v'))
if ($Version.Major -ne 24 -or $Version -lt [version]'24.18.0') {
    throw 'The app requires Node.js 24.18.0 or later in the 24.x series.'
}
if ((& $Pnpm --version).Trim() -ne '11.22.0') {
    throw 'Use the project-approved pnpm 11.22.0; do not change global tools automatically.'
}
if (-not (Test-Path -LiteralPath (Join-Path $Repo 'pnpm-lock.yaml'))) {
    throw 'Missing genuine pnpm-lock.yaml. Preserve the prepared owner lockfile; do not recreate it here.'
}
if (-not (Test-Path -LiteralPath (Join-Path $Repo 'node_modules'))) {
    throw 'Dependencies are not installed. Review the lock, then run pnpm install --frozen-lockfile separately.'
}
if ($Mode -eq 'Desktop') {
    Get-Command cargo -ErrorAction Stop | Out-Null
    foreach ($Lock in @('native-core\Cargo.lock','src-tauri\Cargo.lock')) {
        if (-not (Test-Path -LiteralPath (Join-Path $Repo $Lock))) {
            throw "Missing genuine $Lock. Do not rerun Prepare."
        }
    }
    Write-Host 'Starting the local Tauri desktop application (Windows/WebView2).' -ForegroundColor Cyan
    & $Pnpm run dev:desktop
} else {
    Write-Host 'Starting the local web frontend. Open the Vite URL in Microsoft Edge.' -ForegroundColor Cyan
    & $Pnpm run dev
}
if ($LASTEXITCODE -ne 0) { throw "Local $Mode launch ended with exit code $LASTEXITCODE." }
