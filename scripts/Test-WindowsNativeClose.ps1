# NW-ScriptId: ps-markdown-native-close-acceptance
# Repository-owned local Windows acceptance: no Git mutations or dependency installs.
[CmdletBinding()]
param(
 [Parameter(Mandatory)]
 [ValidatePattern('^[0-9a-f]{40}$')]
 [string]$ExpectedHead
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if (-not $IsWindows) { throw 'This acceptance requires native Windows 11.' }

# WebView2 150+ ignores environment-variable CDP switches from elevated
# applications. Use an ordinary medium-integrity shell; no registry changes.
$Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$Principal = [Security.Principal.WindowsPrincipal]::new($Identity)
if ($Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'BLOCKED: PowerShell is elevated. Run this native CDP acceptance from a normal non-Administrator PowerShell window. Do not change WebView2 policy or registry values.'
}
Write-Host 'HOST_INTEGRITY=non-elevated' -ForegroundColor Cyan

$Repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Repo
if ((git branch --show-current).Trim() -ne 'qualify/windows-native-20261009') {
    throw 'Unexpected qualification branch; preserve work and stop.'
}
if ((git rev-parse HEAD).Trim() -ne $ExpectedHead) {
    throw 'Unexpected HEAD; synchronize through reviewed Git steps first.'
}
$Allowed = @('?? native-core/Cargo.lock','?? pnpm-lock.yaml','?? src-tauri/Cargo.lock')
if (Compare-Object $Allowed @(git status --porcelain=v1 --untracked-files=all)) {
    throw 'Unexpected tracked/untracked files; preserve them and stop.'
}
$Hashes = @{
 'pnpm-lock.yaml'='0F112F9D9E34AA3A3BDD00ACB86B38B4800CEDB0E255352C6CFD92230C2DBCA0'
 'native-core/Cargo.lock'='3790CC1E7EE7F95C5DB06ED6559843765266D8787452D1F307EA93FD6D410FAA'
 'src-tauri/Cargo.lock'='F0E125061E7EA5ACD8C5B61774EBA6E7CABB69869BCCBDA7D73712848C87CC96'
}
foreach ($Name in $Hashes.Keys) {
    $Path = Join-Path $Repo $Name
    if (-not (Test-Path -LiteralPath $Path)) { throw "Missing lock: $Name" }
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Hashes[$Name]) {
        throw "Changed genuine lock: $Name"
    }
}
if (Get-Process -Name 'app-markdown-editor' -ErrorAction SilentlyContinue) {
    throw 'Native app is already running. Do not compete for foreground ownership.'
}
$Node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
$Cargo = (Get-Command cargo.exe -CommandType Application -ErrorAction Stop).Source
$PowerShell = (Get-Command pwsh.exe -CommandType Application -ErrorAction Stop).Source
$NodeVersion = [version]((& $Node --version).TrimStart('v'))
if ($NodeVersion.Major -ne 24 -or $NodeVersion -lt [version]'24.18.0') {
    throw 'Expected pinned Node 24.18+ (not Node 25).'
}
if ((pnpm --version).Trim() -ne '11.22.0') { throw 'Expected pnpm 11.22.0.' }
if (-not (Test-Path -LiteralPath (Join-Path $Repo 'node_modules/@playwright/test'))) {
    throw 'Playwright dependencies are missing. Do not auto-install.'
}
# Parse-only validation; do not execute the helper or change user policies.
foreach ($HelperName in @('Send-NativeClose.ps1','Collect-NativeCdpDiagnostics.ps1')) {
    $HelperPath = Join-Path $Repo ('scripts/' + $HelperName)
    $Tokens = $null
    $ParseErrors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile(
        $HelperPath, [ref]$Tokens, [ref]$ParseErrors
    )
    if (@($ParseErrors).Count -ne 0) {
        throw "Native PowerShell helper contains a syntax error: $HelperName"
    }
}
$Runner = Join-Path $Repo 'scripts/accept-native-close.mjs'
& $Node --check $Runner
if ($LASTEXITCODE -ne 0) { throw 'Native test runner JavaScript syntax check failed.' }
$RunRoot = Join-Path $Repo ('reports/local/native-close-acceptance-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $PID)
if (Test-Path -LiteralPath $RunRoot) { throw 'Acceptance output already exists.' }
New-Item -ItemType Directory -Path $RunRoot -ErrorAction Stop | Out-Null
Write-Host "EVIDENCE=$RunRoot" -ForegroundColor Cyan

Write-Host '=== LOCKED NATIVE DEBUG BUILD ===' -ForegroundColor Cyan
& $Cargo build --manifest-path (Join-Path $Repo 'src-tauri/Cargo.toml') --locked
if ($LASTEXITCODE -ne 0) { throw "Cargo build failed. Evidence retained at $RunRoot" }

Write-Host '=== AUTOMATED NATIVE WINDOWS CLOSE / DOCUMENT SAFETY ===' -ForegroundColor Cyan
$PriorHeadEnvironment = [Environment]::GetEnvironmentVariable('NW_MARKDOWN_SOURCE_HEAD','Process')
try {
    $env:NW_MARKDOWN_SOURCE_HEAD = $ExpectedHead
    & $Node $Runner $RunRoot $PowerShell
    $Result = $LASTEXITCODE
}
finally {
    [Environment]::SetEnvironmentVariable('NW_MARKDOWN_SOURCE_HEAD',$PriorHeadEnvironment,'Process')
}
foreach ($Name in $Hashes.Keys) {
    if ((Get-FileHash -LiteralPath (Join-Path $Repo $Name) -Algorithm SHA256).Hash -ne $Hashes[$Name]) {
        throw "Dependency lock changed during acceptance: $Name"
    }
}
if (Compare-Object $Allowed @(git status --porcelain=v1 --untracked-files=all)) {
    throw 'Unexpected repository changes after acceptance; inspect without cleanup.'
}
$Receipt = Join-Path $RunRoot 'report.json'
if (-not (Test-Path -LiteralPath $Receipt)) {
    throw "Native runner did not produce a report (exit $Result): $RunRoot"
}
try {
    $Report = Get-Content -LiteralPath $Receipt -Raw -ErrorAction Stop |
        ConvertFrom-Json -AsHashtable -ErrorAction Stop
}
catch {
    throw "Malformed native acceptance receipt: $Receipt"
}
if ($Report -isnot [System.Collections.IDictionary] -or
    $Report['schemaVersion'] -ne 1 -or
    $Report['sourceHead'] -ne $ExpectedHead) {
    throw "Native acceptance receipt has unexpected schema or HEAD: $Receipt"
}

$Cases = @($Report['scenarios'])
Write-Host "NATIVE_CLOSE_RECEIPT_STATUS=$($Report['status'])" -ForegroundColor Cyan
foreach ($Case in $Cases) {
    Write-Host "NATIVE_CLOSE_CASE=$($Case['name']) status=$($Case['status']) exit=$($Case['nativeExitCode'])"
}
if ($Result -ne 0 -or $Report['status'] -ne 'PASS') {
    throw "Native automation did not qualify (exit $Result): $Receipt"
}
$RequiredCases = @(
    '01-clean-native-x'
    '02-dirty-cancel-discard'
    '03-dirty-save-existing'
    '04-conflict-save-blocked'
    '05-clean-existing-no-write'
)
$ActualCases = @($Cases | ForEach-Object { $_['name'] })
$BadCases = @($Cases | Where-Object {
    $_['status'] -ne 'PASS' -or $_['nativeExitCode'] -ne 0
})
if ($Cases.Count -ne $RequiredCases.Count -or
    (Compare-Object $RequiredCases $ActualCases) -or
    $BadCases.Count -gt 0) {
    throw "Native acceptance receipt does not prove all five cases: $Receipt"
}
Write-Host 'NATIVE_CLOSE_ACCEPTANCE=PASS' -ForegroundColor Green
Write-Host "EVIDENCE=$RunRoot"
git rev-parse HEAD
