# Runs every check in the repository.
#
#   pwsh tests/run-all.ps1
#   pwsh tests/run-all.ps1 -WithCompiler
#
# The four node suites, the installer test and the patch test need nothing but
# node, PowerShell and git. -WithCompiler adds the recorder harness, which
# compiles the real src/audio/recorder.cpp and parses the WAV files it writes -
# that one needs a C++ compiler with a usable STL and Python.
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

$results = New-Object System.Collections.Generic.List[object]

function Invoke-Step([string]$name, [string]$exe, [string[]]$arguments) {
    Write-Host ""
    Write-Host "== $name" -ForegroundColor Cyan

    $output = & $exe @arguments 2>&1
    $code = $LASTEXITCODE
    $output | ForEach-Object { Write-Host "  $_" }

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
Invoke-Step "themes"           $node @("themes/tests/theme.test.mjs")
Invoke-Step "theme cascade"    $node @("themes/tests/cascade.test.mjs")

# apply.ps1 is a script, so it runs in this PowerShell rather than a new one.
$applyTest = Join-Path $here "..\themes\tests\apply.test.ps1"
if (Test-Path $applyTest) {
    Invoke-Step "theme installer" (Join-Path $PSHOME "powershell.exe") @(
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Resolve-Path $applyTest).Path
    )
}

# The patches claim to apply to an unmodified upstream tree. That is checkable,
# and it is the only suite that needs git.
$patchTest = Join-Path $here "patch.test.ps1"
if (Test-Path $patchTest) {
    Invoke-Step "patches" (Join-Path $PSHOME "powershell.exe") @(
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Resolve-Path $patchTest).Path
    )
}

if ($WithCompiler) {
    Invoke-Step "recorder harness" (Join-Path $PSHOME "powershell.exe") @(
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
