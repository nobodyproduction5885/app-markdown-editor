# Run from a reviewed Git checkout. This script installs no toolchain and changes no machine policy.
[CmdletBinding()]
param([ValidateSet('Prepare','Validate','Build')][string]$Stage = 'Validate')
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-StrictMode -Version Latest
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Repo
if (-not $IsWindows) { throw 'This procedure is for Windows. No cross-compilation claim is made.' }
$Node = (Get-Command node -ErrorAction Stop).Source
$Pnpm = (Get-Command pnpm -ErrorAction Stop).Source
$Cargo = (Get-Command cargo -ErrorAction Stop).Source
$NodeVersion = [version]((& $Node --version).TrimStart('v'))
if ($NodeVersion -lt [version]'24.18.0' -or $NodeVersion.Major -ne 24) { throw 'Use the declared Node 24.18.0+ / <25 toolchain.' }
if ((& $Pnpm --version).Trim() -ne '11.22.0') { throw 'This source declares pnpm 11.22.0. Resolve an intentional toolchain change separately.' }
Write-Host "REPO=$Repo"
& $Node --version
& $Pnpm --version
& $Cargo --version
if ($Stage -eq 'Prepare') {
    # Never silently overwrite an already resolved local graph.
    $ExistingLocks = @('pnpm-lock.yaml','native-core\Cargo.lock','src-tauri\Cargo.lock') |
        Where-Object { Test-Path -LiteralPath (Join-Path $Repo $_) }
    if ($ExistingLocks) {
        throw "Lockfile(s) already exist: $($ExistingLocks -join ', '). Preserve and review them. Do not rerun Prepare on the owner qualification branch."
    }
    # The first real resolution is explicitly separate from qualification.
    # Review newly generated locks and lifecycle-script requests. Never hand-edit integrity data.
    & $Pnpm install --lockfile-only --ignore-scripts
    & $Cargo generate-lockfile --manifest-path "$Repo\native-core\Cargo.toml"
    & $Cargo generate-lockfile --manifest-path "$Repo\src-tauri\Cargo.toml"
    Write-Host 'Dependency locks generated. Review them before Validate/Build. No application acceptance has run.'
    return
}
foreach ($Lock in @('pnpm-lock.yaml','native-core\Cargo.lock','src-tauri\Cargo.lock')) {
    if (-not (Test-Path -LiteralPath (Join-Path $Repo $Lock))) {
        throw "Missing genuine $Lock. Run the explicit Prepare stage, then review the result."
    }
}
& $Pnpm install --frozen-lockfile
# Browser acceptance uses installed Microsoft Edge (Playwright channel msedge); no Chromium download is required.
& $Pnpm run checkpoint
if ($Stage -eq 'Build') {
    & $Pnpm run build:desktop
    Write-Host "Installer output: $Repo\src-tauri\target\release\bundle\nsis"
    Write-Host 'A built installer is not installed acceptance. Follow docs\WINDOWS-ACCEPTANCE.md on disposable documents.'
}
