# Collect read-only evidence for the exact native process launched by the
# Markdown Editor harness. Do not change WebView2/Edge policies or registry.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][int]$ProcessId,
 [Parameter(Mandatory)][string]$ExpectedExecutable,
 [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Port,
 [Parameter(Mandatory)][string]$OutputPath
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Native CDP diagnostics require Windows.' }
$Root = ([IO.Path]::GetFullPath(
    (Join-Path (Split-Path -Parent $PSScriptRoot) 'reports\local')
)).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$Destination = [IO.Path]::GetFullPath($OutputPath)
if (-not $Destination.StartsWith($Root,[StringComparison]::OrdinalIgnoreCase)) {
 throw 'Diagnostic output must remain inside the repository reports/local directory.'
}
$Owned = Get-Process -Id $ProcessId -ErrorAction Stop
$Actual = $Owned.Path
if (-not $Actual -or -not [IO.Path]::GetFullPath($Actual).Equals(
 [IO.Path]::GetFullPath($ExpectedExecutable),[StringComparison]::OrdinalIgnoreCase
)) { throw 'Unexpected native process identity; no information collected.' }
$Principal = [Security.Principal.WindowsPrincipal]::new(
 [Security.Principal.WindowsIdentity]::GetCurrent()
)
$Elevated = $Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

$Descendants = [Collections.Generic.List[object]]::new()
$Pending = [Collections.Generic.Queue[int]]::new()
$Visited = [Collections.Generic.HashSet[int]]::new()
$Errors = [Collections.Generic.List[string]]::new()
$Pending.Enqueue($ProcessId)
while ($Pending.Count -gt 0 -and $Descendants.Count -lt 64) {
 $Parent = $Pending.Dequeue()
 if (-not $Visited.Add($Parent)) { continue }
 try {
  $Children = @(Get-CimInstance -ClassName Win32_Process -Filter "ParentProcessId = $Parent" -ErrorAction Stop)
 }
 catch {
  $Errors.Add("Process child query unavailable for $Parent")
  continue
 }
 foreach ($Child in $Children) {
  if ($Descendants.Count -ge 64) { break }
  $Version = $null
  if ($Child.Name -eq 'msedgewebview2.exe' -and $Child.ExecutablePath) {
   try { $Version = (Get-Item -LiteralPath $Child.ExecutablePath -ErrorAction Stop).VersionInfo.ProductVersion }
   catch { $Errors.Add("WebView2 runtime version unavailable for $($Child.ProcessId)") }
  }
  $CommandLine = [string]$Child.CommandLine
  $ExpectedFlag = '--remote-debugging-port=' + [regex]::Escape([string]$Port) + '(?:\s|$)'
  $Descendants.Add([pscustomobject]@{
   pid = [int]$Child.ProcessId
   parentPid = [int]$Child.ParentProcessId
   name = [string]$Child.Name
   webviewRuntimeVersion = $Version
   cdpFlagPresent = ($CommandLine -match '--remote-debugging-port')
   expectedCdpPortPresent = ($CommandLine -match $ExpectedFlag)
  })
  $Pending.Enqueue([int]$Child.ProcessId)
 }
}
$Listening = @()
try {
 if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
  $Listening = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
   ForEach-Object { [int]$_.OwningProcess })
 }
}
catch { $Errors.Add('Read-only TCP listener query unavailable.') }
$Report = [ordered]@{
 schemaVersion = 1
 type = 'native-webview2-cdp-readonly'
 inspectedAt = (Get-Date).ToString('o')
 appPid = $ProcessId
 appMainWindowPresent = ($Owned.MainWindowHandle -ne [IntPtr]::Zero)
 highIntegrityHost = [bool]$Elevated
 loopbackPort = $Port
 portListeningPids = $Listening
 descendants = @($Descendants.ToArray())
 errors = @($Errors.ToArray())
}
$Report | ConvertTo-Json -Depth 8 |
 Set-Content -LiteralPath $Destination -Encoding utf8 -NoNewline
Write-Output "CDP_DIAGNOSTIC=$Destination"
