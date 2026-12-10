# The settings instrument for REQ-SET-1.
#
#   pwsh .redesign/check-settings.ps1
#
# Feeds the loader five states of an abaddon.ini and reads what it decided:
# the three migration answers (the old [gui] animations bool set true, set
# false, and absent), plus two explicit [gui] motion values that must win over
# the old key. Every state is loaded twice with the file's SHA-256 taken either
# side of each run, because the requirement is not only "the mode is right" but
# "loading twice changed nothing".
#
# What this proves and what it does not:
#   - it runs the built client's real settings loader, not a reimplementation;
#   - it takes the real exit path, SettingsManager::Close(), so the write path
#     is exercised and the hash is measured rather than assumed;
#   - it does not open a window, so it says nothing about what the mode looks
#     like. That is REQ-STATES-2 and the motion walkthrough in step 2.
#
# The fixtures carry no discord token on purpose: a token moves to the keychain
# during load, which is a legitimate rewrite and would make the hash check a
# lie about something that has nothing to do with motion.

[CmdletBinding()]
param(
    [string]$Exe = "",
    [string]$Bundle = ""
)

$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here

if (-not $Exe) { $Exe = Join-Path $root "build-standalone\abaddon.exe" }
if (-not $Bundle) { $Bundle = Join-Path $root "dist\Abaddon" }

$checks = 0
$failures = New-Object System.Collections.Generic.List[string]

function Ok([string]$label, [bool]$condition, [string]$detail = "") {
    $script:checks++
    if ($condition) {
        Write-Host "  ok   $label"
        return
    }
    $script:failures.Add($label)
    $suffix = if ($detail) { "  $detail" } else { "" }
    Write-Host "  FAIL $label$suffix" -ForegroundColor Red
}

function Get-Sha256([string]$path) {
    return (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
}

# GUI subsystem binaries do not block a direct call and do not set
# $LASTEXITCODE, so every run goes through Start-Process with -Wait. Output is
# redirected to files because a windowless run still has to be read.
$scriptPath = $Exe
function Invoke-Loader([string]$config, [string]$sandbox, [string]$tag) {
    $stdout = Join-Path $sandbox "$tag.out"
    $stderr = Join-Path $sandbox "$tag.err"
    $process = Start-Process -FilePath $scriptPath -ArgumentList "--print-motion" -Wait -PassThru `
        -RedirectStandardOutput $stdout -RedirectStandardError $stderr `
        -WorkingDirectory $sandbox
    $text = if (Test-Path -LiteralPath $stdout) { [System.IO.File]::ReadAllText($stdout) } else { "" }
    return @{ Exit = $process.ExitCode; Text = $text; Stderr = if (Test-Path -LiteralPath $stderr) { [System.IO.File]::ReadAllText($stderr) } else { "" } }
}

if (-not (Test-Path -LiteralPath $Exe)) {
    Write-Host "  FAIL $Exe does not exist" -ForegroundColor Red
    exit 1
}

$sandbox = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-motion-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $sandbox | Out-Null

$previousConfig = $env:ABADDON_CONFIG
$previousNoFc = $env:ABADDON_NO_FC
$previousPath = $env:PATH

try {
    # Font setup reads fonts\fonts.conf relative to the working directory and
    # writes a merged cache there. This instrument does not need fonts, and it
    # must not write into a real install folder, so it skips that step.
    $env:ABADDON_NO_FC = "1"
    if (Test-Path -LiteralPath (Join-Path $Bundle "libgtk-3-0.dll")) {
        $env:PATH = $Bundle + ";" + $previousPath
    }

    # name, file body, expected mode key
    $states = @(
        @{ Name = "animations=true loads as On";                 Body = "[gui]`nanimations=true`n";  Want = "on" },
        @{ Name = "animations=false loads as Off";               Body = "[gui]`nanimations=false`n"; Want = "off" },
        @{ Name = "no motion key at all loads as Follow system"; Body = "[gui]`n";                  Want = "follow" },
        @{ Name = "an explicit motion=2 wins over animations=true"; Body = "[gui]`nanimations=true`nmotion=2`n"; Want = "off" },
        @{ Name = "an explicit motion=1 wins over animations=false"; Body = "[gui]`nanimations=false`nmotion=1`n"; Want = "on" }
    )

    $count = 0
    foreach ($state in $states) {
        $count++
        $config = Join-Path $sandbox ("abaddon-$count.ini")
        $utf8 = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($config, $state.Body, $utf8)
        $env:ABADDON_CONFIG = $config

        Write-Host ""
        Write-Host "== $($state.Name)"

        $before = Get-Sha256 $config
        $first = Invoke-Loader $config $sandbox "$count-a"
        $mid = Get-Sha256 $config
        $second = Invoke-Loader $config $sandbox "$count-b"
        $after = Get-Sha256 $config

        $motion = if ($first.Text -match "motion=(\w+)") { $Matches[1] } else { "(none)" }
        $resolved = if ($first.Text -match "resolved=(\w+)") { $Matches[1] } else { "(none)" }

        Ok "$($state.Name): exit 0" ($first.Exit -eq 0) "exit $($first.Exit), stderr: $($first.Stderr.Trim())"
        Ok "$($state.Name): reads motion=$($state.Want)" ($motion -eq $state.Want) "read motion=$motion, resolved=$resolved"
        Ok "$($state.Name): the first launch leaves the file alone" ($before -eq $mid) "$before -> $mid"
        Ok "$($state.Name): the second launch leaves the file alone" ($mid -eq $after) "$mid -> $after"
        Ok "$($state.Name): the second run reads the same mode" (
            ($second.Text -match "motion=(\w+)") -and $Matches[1] -eq $state.Want
        ) "second read: $($second.Text.Trim())"
    }

    # Follow is the one mode whose resolved answer comes from the desktop rather
    # than the file, so it is printed, not asserted: the instrument runs on
    # whatever machine it is on and must not demand a particular desktop setting.
    $followConfig = Join-Path $sandbox "follow.ini"
    [System.IO.File]::WriteAllText($followConfig, "[gui]`n", (New-Object System.Text.UTF8Encoding($false)))
    $env:ABADDON_CONFIG = $followConfig
    $probe = Invoke-Loader $followConfig $sandbox "follow"
    $followResolved = if ($probe.Text -match "resolved=(\w+)") { $Matches[1] } else { "(none)" }

    Write-Host ""
    Write-Host "== notes"
    Write-Host "  note follow system resolved to motion $followResolved on this desktop"
    Write-Host "  note these runs open no window; what the mode looks like is REQ-STATES-2"
} finally {
    $env:ABADDON_CONFIG = $previousConfig
    $env:ABADDON_NO_FC = $previousNoFc
    $env:PATH = $previousPath
    Remove-Item -LiteralPath $sandbox -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "  checks: $checks   failures: $($failures.Count)"
if ($failures.Count -gt 0) {
    exit 1
}
exit 0
