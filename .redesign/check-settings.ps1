# The settings instrument for REQ-SET-1.
#
#   pwsh .redesign/check-settings.ps1
#
# Feeds the loader five states of an abaddon.ini and reads what it decided:
# the three migration answers (the old [gui] animations bool set true, set
# false, and absent), plus two explicit [gui] motion values that must win over
# the old key. Every state is loaded twice with a fingerprint of the file taken
# either side of each run, because the requirement is not only "the mode is
# right" but "loading twice changed nothing".
#
# The fingerprint is content, length and write time together. A hash alone says
# the bytes match; it does not say nobody wrote them, and a save that writes
# identical content is exactly the failure this requirement exists to catch.
# The instrument proves that about itself before it measures anything: it
# rewrites a scratch file with its own bytes and shows the hash unchanged and
# the fingerprint moved.
#
# What this proves and what it does not:
#   - it runs the built client's real settings loader, not a reimplementation;
#   - it takes the real exit path, SettingsManager::Close(), so the write path
#     is exercised and the file is measured rather than assumed;
#   - it does not open a window, so it says nothing about what the mode looks
#     like. That is REQ-STATES-2 and the motion walkthrough in step 2.
#
# The fixtures carry no discord token on purpose: a token moves to the keychain
# during load, which is a legitimate rewrite and would make the check a lie
# about something that has nothing to do with motion.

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

# A hash says the bytes are the same, not that nobody wrote them. A save that
# writes identical content leaves the hash untouched and moves the timestamp -
# measured, not assumed: rewriting a fixture with its own bytes kept SHA-256
# equal and moved LastWriteTimeUtc. The file is therefore fingerprinted by
# content, length and write time together, and "a launch changes nothing" means
# all three.
function Get-Stamp([string]$path) {
    $hash = Get-Sha256 $path
    $info = Get-Item -LiteralPath $path
    return "$hash|$($info.Length)|$($info.LastWriteTimeUtc.Ticks)"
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
        @{ Name = "an explicit motion=1 wins over animations=false"; Body = "[gui]`nanimations=false`nmotion=1`n"; Want = "on" },
        # The shapes a file has before anything has been saved. They are here
        # because both of them used to kill the process: the migration asked for
        # [gui] motion before checking that [gui] existed, GKeyFile throws instead
        # of answering "no", and the throw reached terminate() before a window was
        # drawn. Every other fixture on this list has a [gui] group.
        @{ Name = "no [gui] group at all loads as Follow system"; Body = "[discord]`ntoken=`n"; Want = "follow" },
        @{ Name = "an empty file loads as Follow system";            Body = "";                        Want = "follow" }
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

        $before = Get-Stamp $config
        $first = Invoke-Loader $config $sandbox "$count-a"
        $mid = Get-Stamp $config
        $second = Invoke-Loader $config $sandbox "$count-b"
        $after = Get-Stamp $config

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

    # The fingerprint's own proof, before any of it is believed: write a file,
    # rewrite it with its own bytes, and show the hash cannot tell while the
    # fingerprint can. Order 5 measured this against the old check - identical
    # write, same hash, moved timestamp - so the instrument now carries the
    # measurement instead of a sentence about it.
    Write-Host ""
    Write-Host "== the fingerprint can see a rewrite that kept the bytes"
    $scratch = Join-Path $sandbox "stamp-proof.txt"
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($scratch, "[gui]`nmotion=1`n", $utf8)
    $hashBefore = Get-Sha256 $scratch
    $stampBefore = Get-Stamp $scratch
    Start-Sleep -Milliseconds 40
    [System.IO.File]::WriteAllText($scratch, "[gui]`nmotion=1`n", $utf8)
    $hashAfter = Get-Sha256 $scratch
    $stampAfter = Get-Stamp $scratch
    Ok "the same bytes produce the same hash, which is the blind spot" ($hashBefore -eq $hashAfter)
    Ok "the fingerprint moves when the file is rewritten unchanged" ($stampBefore -ne $stampAfter) "$stampBefore -> $stampAfter"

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
