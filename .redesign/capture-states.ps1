# REQ-STATES-2: the three states are photographable.
#
#   pwsh .redesign/capture-states.ps1
#   pwsh .redesign/capture-states.ps1 -Only channel:empty
#
# Launches the built client nine times, once per list per state, and saves one
# PNG per launch into .redesign/evidence/states-<commit>/.
#
# The surface is the stylebook's --state flag: one pane, one state, one window,
# the widget tree the client builds and nothing else on screen to crop around.
# That is why the nine files can be produced without a Discord connection and
# without knowing where a widget sits in a larger window.
#
# What this proves and what it does not:
#   - it proves the state can be produced on demand and reaches the screen;
#   - it proves two states of the same list are not the same picture;
#   - it does not prove the wording is right - the words come from the same table
#     the client's call sites are copied into, and a copy can drift.
#
# Capture method: PrintWindow with PW_RENDERFULLCONTENT asks the window manager
# for the composed surface, which needs no focus and leaves the desktop alone. If
# that returns a blank frame the probe falls back to reading the screen inside the
# window's rectangle, which does need the window in front - so the fallback is
# recorded per file rather than passed off as the first method.

[CmdletBinding()]
param(
    [string]$Exe,
    [string]$OutDir,
    [string[]]$Only,
    [ValidateSet('Auto', 'PrintWindow', 'Screen')]
    [string]$Method = 'Auto'
)

$ErrorActionPreference = 'Continue'
# $PSScriptRoot is not in scope while parameter defaults are evaluated in
# PowerShell 5.1, so the paths are resolved after the parameters are bound.
$root = $PSScriptRoot
if (-not $Exe) { $Exe = Join-Path $root '..\build-standalone\abaddon.exe' }

Set-Location (Join-Path $root '..')
$repo = (Get-Location).Path

# The standalone binary links against the UCRT64 runtime that is not on the
# system PATH - launched without it the process dies before a window with an
# empty exit code and no message. The shipped dist folder carries its own copies
# and is used when it is there, so the probe works on a machine without msys2.
$runtime = Join-Path $root '..\build-standalone'
$dist = Join-Path $root '..\dist\Abaddon'
$runtimeDir = $null
foreach ($candidate in @((Join-Path $root '..\dist\Abaddon'), 'C:\Users\vuurth\msys64\ucrt64\bin')) {
    if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'libgtk-3-0.dll'))) {
        $runtimeDir = (Resolve-Path -LiteralPath $candidate).Path
        break
    }
}
if (-not $runtimeDir) {
    Write-Host '  no GTK runtime found - looked in dist\Abaddon and the msys2 ucrt64 tree'
    exit 127
}
$env:PATH = "$runtimeDir;$env:PATH"
Write-Host "  runtime: $runtimeDir"

Add-Type -AssemblyName System.Drawing

# The class name is unique so a second Add-Type in the same session - running the
# probe twice from one shell - does not collide with the first.
if (-not ('StateProbe.Win32' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace StateProbe {
    public static class Win32 {
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);

        [DllImport("user32.dll")]
        public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hwnd);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hwnd);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hwnd);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextW")]
        public static extern int GetWindowText(IntPtr hwnd, System.Text.StringBuilder text, int maxCount);
    }
}
'@
}

[StateProbe.Win32]::SetProcessDPIAware() | Out-Null

$states = @(
    'channel:empty', 'channel:loading', 'channel:error',
    'member:empty', 'member:loading', 'member:error',
    'message:empty', 'message:loading', 'message:error'
)

if ($Only -and $Only.Count -gt 0) {
    $unknown = $Only | Where-Object { $states -notcontains $_ }
    if ($unknown) {
        Write-Host "  unknown state(s): $($unknown -join ', ')"
        exit 2
    }
    $states = $Only
}

if (-not (Test-Path -LiteralPath $Exe)) {
    Write-Host "  no binary at $Exe - build first"
    exit 127
}
$Exe = (Resolve-Path -LiteralPath $Exe).Path

if (-not $OutDir) {
    $commit = (git rev-parse --short HEAD) 2>$null
    if (-not $commit) { $commit = 'nocommit' }
    $OutDir = Join-Path $repo ".redesign\evidence\states-$commit"
}
if (-not (Test-Path -LiteralPath $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$checks = 0
$failures = 0
function Check([string]$label, [bool]$ok, [string]$detail = '') {
    $script:checks++
    if ($ok) {
        Write-Host "  ok   $label"
    } else {
        $script:failures++
        Write-Host "  FAIL $label$(if ($detail) { "  $detail" })"
    }
}

# How many different colours a frame carries. A blank or single-colour capture is
# the failure mode of both methods - PrintWindow on a window that does not answer
# WM_PRINT, and a screen read of a window that something else is covering - so the
# same number rejects both.
function Measure-Colours($bitmap) {
    $seen = @{}
    $w = $bitmap.Width
    $h = $bitmap.Height
    for ($y = 0; $y -lt $h; $y += 4) {
        for ($x = 0; $x -lt $w; $x += 4) {
            $seen[$bitmap.GetPixel($x, $y).ToArgb()] = $true
        }
    }
    return $seen.Count
}

function Wait-ForWindow($process, [int]$milliseconds = 20000) {
    $deadline = (Get-Date).AddMilliseconds($milliseconds)
    while ((Get-Date) -lt $deadline) {
        $process.Refresh()
        if ($process.HasExited) { return [IntPtr]::Zero }
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) { return $process.MainWindowHandle }
        Start-Sleep -Milliseconds 100
    }
    return [IntPtr]::Zero
}

function Save-Window([IntPtr]$hwnd, [string]$path, [string]$method) {
    $rect = New-Object StateProbe.Win32+RECT
    if (-not [StateProbe.Win32]::GetWindowRect($hwnd, [ref]$rect)) { return $null }
    $w = $rect.Right - $rect.Left
    $h = $rect.Bottom - $rect.Top
    if ($w -le 0 -or $h -le 0) { return $null }

    $bitmap = New-Object System.Drawing.Bitmap($w, $h)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)

    if ($method -eq 'screen') {
        [StateProbe.Win32]::BringWindowToTop($hwnd) | Out-Null
        [StateProbe.Win32]::SetForegroundWindow($hwnd) | Out-Null
        Start-Sleep -Milliseconds 250
        $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, (New-Object System.Drawing.Size($w, $h)))
    } else {
        $hdc = $graphics.GetHdc()
        # 2 = PW_RENDERFULLCONTENT: take the composed frame, not a WM_PRINT reply.
        [StateProbe.Win32]::PrintWindow($hwnd, $hdc, 2) | Out-Null
        $graphics.ReleaseHdc($hdc)
    }

    $colours = Measure-Colours $bitmap
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()

    return [pscustomobject]@{ Width = $w; Height = $h; Colours = $colours }
}

$results = @()
$index = 0

foreach ($state in $states) {
    $index++
    $name = $state.Replace(':', '-')
    $path = Join-Path $OutDir "$name.png"

    Write-Host ("  [{0}/{1}] {2}" -f $index, $states.Count, $state)

    # The working directory is the repo root because Platform::FindResourceFolder
    # returns "." on Windows - res/css is found relative to where the process
    # starts, not relative to the binary.
    $errFile = Join-Path $env:TEMP "state-$name.err"
    $outFile = Join-Path $env:TEMP "state-$name.out"
    $process = Start-Process -FilePath $Exe -ArgumentList '--stylebook', "--state=$state" `
        -WorkingDirectory $repo -PassThru -RedirectStandardError $errFile -RedirectStandardOutput $outFile
    try {
        $hwnd = Wait-ForWindow $process
        Check "$state opens a window" ($hwnd -ne [IntPtr]::Zero) 'no window handle within 20s'
        if ($hwnd -eq [IntPtr]::Zero) { continue }

        # A modal owned by the same process is still "the" window, so a startup
        # dialog would be photographed and filed as channel:empty. The stylebook
        # window carries the app title; the dialogs carry their own.
        $titleBuffer = New-Object System.Text.StringBuilder 256
        [StateProbe.Win32]::GetWindowText($hwnd, $titleBuffer, 256) | Out-Null
        $windowTitle = $titleBuffer.ToString()
        Check "$state window is the page, not a dialog" ($windowTitle -eq 'Abaddon') "title was '$windowTitle'"
        if ($windowTitle -ne 'Abaddon') { continue }

        # The first frame of a GTK window is the background before the stylesheet
        # has been applied. A quarter second after the handle exists the sheet is
        # in and the pane has been through one allocation.
        Start-Sleep -Milliseconds 700

        $method = if ($Method -eq 'Auto') { 'printwindow' } else { $Method.ToLower() }
        $shot = Save-Window $hwnd $path $method

        if ($Method -eq 'Auto' -and ($null -eq $shot -or $shot.Colours -lt 16)) {
            Write-Host "         composed frame was blank ($($shot.Colours) colours), reading the screen instead"
            $method = 'screen'
            $shot = Save-Window $hwnd $path $method
        }

        Check "$state produced a frame" ($null -ne $shot -and (Test-Path -LiteralPath $path))
        if ($null -ne $shot) {
            Check "$state is not a blank frame" ($shot.Colours -ge 16) "$($shot.Colours) distinct colours"
            $results += [pscustomobject]@{
                State   = $state
                File    = $name + '.png'
                Method  = $method
                Width   = $shot.Width
                Height  = $shot.Height
                Colours = $shot.Colours
            }
        }

        # A frame of the wrong stylesheet is a frame of the wrong thing. The
        # client keeps the last clean sheet when a new one fails to parse, and on a
        # cold launch that means no sheet at all - the GTK theme alone, drawn in
        # the window's own colours, which photographs perfectly well and proves
        # nothing. Every parse error is logged, so the log is the oracle.
        $ui = @(Get-Content -LiteralPath $outFile -ErrorAction SilentlyContinue | Where-Object { $_ -match 'parse error|stylesheet .* not applied' })
        Check "$state rendered under the theme's own sheet" ($ui.Count -eq 0) ($ui -join ' | ')
    } finally {
        try {
            $process.Refresh()
            if (-not $process.HasExited) {
                $process.CloseMainWindow() | Out-Null
                if (-not $process.WaitForExit(3000)) { $process.Kill() }
            }
        } catch { }
        # The stylebook's own claim is released when the process ends; a kill can
        # leave the next launch racing it, so the handle is waited on rather than
        # assumed.
        try { $process.WaitForExit(3000) | Out-Null } catch { }
    }
}

Write-Host ''
Write-Host '  method   state             size      colours'
foreach ($r in $results) {
    Write-Host ("  {0,-8} {1,-16} {2,-9} {3}" -f $r.Method, $r.State, "$($r.Width)x$($r.Height)", $r.Colours)
}

# Nine files exist, and no two of them are the same picture. The second half is
# the one the requirement actually turns on: three states that render identically
# are three files that prove nothing.
$files = $states | ForEach-Object { Join-Path $OutDir ($_.Replace(':', '-') + '.png') }
$present = $files | Where-Object { Test-Path -LiteralPath $_ }
Check "one file per list per state ($($states.Count))" ($present.Count -eq $states.Count) "$($present.Count) of $($states.Count) present"

$byState = @{}
foreach ($state in $states) {
    $file = Join-Path $OutDir ($state.Replace(':', '-') + '.png')
    if (-not (Test-Path -LiteralPath $file)) { continue }
    $byState[$state] = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
}

$duplicates = @()
foreach ($list in @('channel', 'member', 'message')) {
    $hashes = @($byState.Keys | Where-Object { $_ -like "$list`:*" } | ForEach-Object { $byState[$_] })
    if (($hashes | Select-Object -Unique).Count -ne $hashes.Count) {
        $duplicates += "$list has two byte-identical states"
    }
}
Check 'no two states of one list are the same picture' ($duplicates.Count -eq 0) ($duplicates -join '; ')

Write-Host ''
Write-Host "  evidence: $OutDir"
Write-Host "  checks: $checks   failures: $failures"

if ($failures -gt 0) { exit 1 }
exit 0
