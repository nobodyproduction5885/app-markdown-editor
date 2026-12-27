# Sends the same Windows system CLOSE command as the title-bar X.
# Target process identity and full executable path are mandatory.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][int]$ProcessId,
 [Parameter(Mandatory)][string]$ExpectedExecutable
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$Process = Get-Process -Id $ProcessId -ErrorAction Stop
$Actual = $Process.Path
if (-not $Actual -or
    -not [string]::Equals([IO.Path]::GetFullPath($Actual),
                          [IO.Path]::GetFullPath($ExpectedExecutable),
                          [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Close target executable identity mismatch.'
}
$Handle = [IntPtr]$Process.MainWindowHandle
if ($Handle -eq [IntPtr]::Zero) { throw 'Expected native top-level window not found.' }
if (-not ('MarkdownWinCloseSender' -as [type])) {
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MarkdownWinCloseSender {
 [DllImport("user32.dll", SetLastError=true)]
 [return: MarshalAs(UnmanagedType.Bool)]
 public static extern bool PostMessage(IntPtr hwnd, uint msg, UIntPtr wParam, IntPtr lParam);
}
'@
}
# WM_SYSCOMMAND / SC_CLOSE; normal title-bar X path. Never WM_DESTROY or process kill.
$Sent = [MarkdownWinCloseSender]::PostMessage(
 $Handle, [uint32]0x0112, [UIntPtr]0xF060, [IntPtr]::Zero
)
if (-not $Sent) { throw "Native close request failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }
Write-Output "NATIVE_CLOSE_REQUEST_SENT pid=$ProcessId"
