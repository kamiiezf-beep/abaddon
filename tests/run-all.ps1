# Runs every check in the repository.
#
#   pwsh tests/run-all.ps1
#   pwsh tests/run-all.ps1 -WithCompiler
#
# The four node suites, the installer test, the patch test and the launcher test
# need nothing but node, PowerShell and git. The launcher test also needs
# cmd.exe, which is part of Windows. -WithCompiler adds the recorder harness,
# which compiles the real src/audio/recorder.cpp and parses the WAV files it
# writes - that one needs a C++ compiler with a usable STL and Python.
#
# None of this builds Abaddon. That needs GTK, and the tree still cannot do it
# on a machine without MSYS2 or the VS C++ workload. See
# tests/recorder-harness/README.md for what the harness does and does not prove.

[CmdletBinding()]
param(
    [switch]$WithCompiler
)

$ErrorActionPreference = "Continue"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
Push-Location $root

# The suites that are scripts run in a fresh host, and the host is whichever one
# this shell is. $PSHOME\powershell.exe is Windows PowerShell 5.1; under
# PowerShell 7 that file does not exist, the launch fails, and $LASTEXITCODE is
# never set - so the summary printed "all green" over five suites that never ran.
$psHost = Join-Path $PSHOME "powershell.exe"
if (-not (Test-Path $psHost)) {
    $psHost = Join-Path $PSHOME "pwsh.exe"
}
if (-not (Test-Path $psHost)) {
    Write-Host "no PowerShell host at $PSHOME - the script suites cannot run" -ForegroundColor Red
    Pop-Location
    exit 1
}

$results = New-Object System.Collections.Generic.List[object]

function Invoke-Step([string]$name, [string]$exe, [string[]]$arguments) {
    Write-Host ""
    Write-Host "== $name" -ForegroundColor Cyan

    if (-not (Test-Path $exe)) {
        Write-Host "  $exe does not exist" -ForegroundColor Red
        $results.Add([pscustomobject]@{ Name = $name; Exit = 127 })
        return
    }

    # A script suite's file is part of the invocation. If it is missing, the host
    # starts and fails with an opaque native status, which is red but says
    # nothing about what is missing. Record the missing file instead.
    $fileAt = [Array]::IndexOf($arguments, "-File")
    if ($fileAt -ge 0 -and $fileAt + 1 -lt $arguments.Count -and -not (Test-Path -LiteralPath $arguments[$fileAt + 1])) {
        Write-Host "  $($arguments[$fileAt + 1]) does not exist" -ForegroundColor Red
        $results.Add([pscustomobject]@{ Name = $name; Exit = 127 })
        return
    }

    # A launch failure leaves $LASTEXITCODE alone, so a stale 0 from the previous
    # step would report green for a suite that did not execute.
    $global:LASTEXITCODE = -1
    $output = & $exe @arguments 2>&1
    $code = $LASTEXITCODE
    $output | ForEach-Object { Write-Host "  $_" }

    # An empty file exits 0 and printed nothing, which is the same lie as a
    # missing one - green for a step that did no work. Every suite in this repo
    # prints its own tally ("checks: N   failures: M"), so a run with no tally,
    # or a tally of zero checks, is recorded as 126 rather than green. A suite
    # that genuinely has nothing to check still has to say so with a number.
    #
    # The failures half of that tally is read too. Order 6 pointed out that the
    # first version only looked at the check count: a suite printing
    # "checks: 5   failures: 3" and exiting 0 reported green, because the exit
    # code was the only thing being believed. The tally is the suite's own
    # verdict and it outranks its exit status - a suite that says it failed did.
    if ($code -eq 0) {
        $text = ($output | Out-String)
        $tally = [regex]::Matches($text, "checks:\s*(\d+)\s+failures:\s*(\d+)")
        if ($tally.Count -eq 0) {
            Write-Host "  no checks tally in the output - the suite ran nothing" -ForegroundColor Red
            $code = 126
        } elseif ([int]$tally[$tally.Count - 1].Groups[1].Value -eq 0) {
            Write-Host "  the suite reported zero checks" -ForegroundColor Red
            $code = 126
        } elseif ([int]$tally[$tally.Count - 1].Groups[2].Value -gt 0) {
            $failed = [int]$tally[$tally.Count - 1].Groups[2].Value
            Write-Host "  the suite reported $failed failures but exited 0" -ForegroundColor Red
            $code = 1
        }
    }

    $results.Add([pscustomobject]@{ Name = $name; Exit = $code })
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) {
    Write-Host "node not found - the suites cannot run" -ForegroundColor Red
    Pop-Location
    exit 1
}

Invoke-Step "recording"        $node @("tests/recording.test.mjs")
Invoke-Step "ghost mode"       $node @("tests/ghost.test.mjs")
Invoke-Step "voice"            $node @("tests/voice.test.mjs")
Invoke-Step "startup"          $node @("tests/startup.test.mjs")
Invoke-Step "packaging"        $node @("tests/packaging.test.mjs")
Invoke-Step "list states"      $node @("tests/states.test.mjs")
Invoke-Step "themes"           $node @("themes/tests/theme.test.mjs")
Invoke-Step "design tokens"    $node @("themes/tests/tokens.test.mjs")
Invoke-Step "base layer"       $node @("themes/tests/base.test.mjs")
Invoke-Step "theme cascade"    $node @("themes/tests/cascade.test.mjs")

# apply.ps1 is a script, so it runs in this PowerShell rather than a new one.
# The five suites below are launched whether or not their file exists: a guard
# that skips a missing suite is a gate that cannot go red for the suite it never
# ran. A missing script makes the launched host fail, which is what "the suite
# did not run" should look like from here.
Invoke-Step "theme installer" $psHost @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    [System.IO.Path]::GetFullPath((Join-Path $here "..\themes\tests\apply.test.ps1"))
)

# The patches claim to apply to an unmodified upstream tree. That is checkable,
# and it is the only suite that needs git.
Invoke-Step "patches" $psHost @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    [System.IO.Path]::GetFullPath((Join-Path $here "patch.test.ps1"))
)

# The bundler decides what goes in the bundle by classifying ldd output. That
# classifier is POSIX shell, so it can be run here against synthetic ldd output
# - no MSYS2, no compiler. bash comes from Git for Windows, which this already
# needs for the patch suite.
Invoke-Step "bundle closure" $psHost @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    [System.IO.Path]::GetFullPath((Join-Path $here "closure.test.ps1"))
)

# run.bat is generated by the bundler from a heredoc, and cmd.exe is the one
# part of the delivery pipeline that does not need MSYS2. This executes the real
# launcher with a probe standing in for the exe.
Invoke-Step "launcher" $psHost @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    [System.IO.Path]::GetFullPath((Join-Path $here "launcher.test.ps1"))
)

# The two shell scripts only ever run inside MSYS2, so nothing here executes
# them. What is checkable offline is what they contain: the configure flags,
# the tools the preflight insists on against the packages that provide them,
# and whether they survive a Windows checkout.
Invoke-Step "build scripts" $psHost @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    [System.IO.Path]::GetFullPath((Join-Path $here "buildflags.test.ps1"))
)

if ($WithCompiler) {
    Invoke-Step "recorder harness" $psHost @(
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
        (Resolve-Path (Join-Path $here "recorder-harness\build.ps1")).Path
    )
}

Pop-Location

Write-Host ""
Write-Host "== summary" -ForegroundColor Cyan
foreach ($result in $results) {
    $verdict = if ($result.Exit -eq 0) { "green" } else { "RED  (exit $($result.Exit))" }
    Write-Host ("  {0,-18} {1}" -f $result.Name, $verdict)
}

$failed = @($results | Where-Object { $_.Exit -ne 0 })
Write-Host ""
if ($failed.Count) {
    Write-Host "$($failed.Count) suite(s) failed" -ForegroundColor Red
    exit 1
}

Write-Host "all green" -ForegroundColor Green
exit 0
