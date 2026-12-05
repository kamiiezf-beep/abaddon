#!/usr/bin/env pwsh
# Compiles the real src/audio/recorder.cpp and checks the WAV it writes.
#
#   pwsh tests/recorder-harness/build.ps1
#   pwsh tests/recorder-harness/build.ps1 -Keep
#
# Why this exists: recording.test.mjs proves the wiring by reading the source,
# which is all that is possible without a compiler. This script goes further -
# it builds the actual recorder and parses the actual files, so the header
# offsets, the byte rate, the drain-on-stop and the clamp are measured rather
# than asserted.
#
# It needs only a C++ compiler that can find the STL. No GTK, no miniaudio, no
# opus, no spdlog (a stub supplies the two logging calls), no Windows SDK
# beyond what the CRT links against. GTK is what makes Abaddon unbuildable on a
# bare machine; the recorder has no GTK in it.

[CmdletBinding()]
param(
    # Keep the build folder so the .exe and the .wav files can be inspected.
    [switch]$Keep,
    # Skip the run and the checks, just prove it compiles.
    [switch]$CompileOnly
)

$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here "..\..")
$srcAudio = Join-Path $root "src\audio"
$build = Join-Path $here "build"

function Fail([string]$message) {
    Write-Host "  FAIL $message" -ForegroundColor Red
    exit 1
}

# ---------------------------------------------------------------- toolchain --

# The compiler is found by looking for the headers, not by trusting PATH or
# vcvars. A VS install can have cl.exe on disk with the C++ workload missing -
# cl reports usage and then cannot find <vector>, which is a confusing way to
# learn that nothing will link.

$roots = @(
    "C:\Program Files\Microsoft Visual Studio",
    "C:\Program Files (x86)\Microsoft Visual Studio",
    "C:\Program Files\LLVM",
    "C:\msys64"
)

$clDir = $null
$includeDirs = @()
$libDirs = @()

# Fast path: the layouts a machine like this one actually has. A recursive
# scan of "C:\Program Files\Microsoft Visual Studio" is ~50k files and takes
# 40 s, which is a long time to wait to compile one translation unit. The scan
# is still there, below, for a layout that is not in this list.
$known = @(
    "C:\Program Files\Microsoft Visual Studio\*\*\SDK\ScopeCppSDK\vc15\VC\bin",
    "C:\Program Files\Microsoft Visual Studio\*\*\VC\Tools\MSVC\*\bin\Hostx64\x64",
    "C:\Program Files (x86)\Microsoft Visual Studio\*\*\VC\Tools\MSVC\*\bin\Hostx64\x64",
    "C:\Program Files\Microsoft Visual Studio\*\*\VC\Tools\MSVC\*\bin\Hostx86\x86"
)

$clCandidates = @()
foreach ($pattern in $known) {
    $clCandidates += @(Get-ChildItem -Path $pattern -Filter cl.exe -ErrorAction SilentlyContinue)
}
if ($clCandidates.Count -eq 0) {
    $clCandidates = @(Get-ChildItem -Path $roots -Recurse -Filter cl.exe -ErrorAction SilentlyContinue |
        Sort-Object FullName -Unique)
}

foreach ($candidate in $clCandidates) {
    $clDirTry = $candidate.DirectoryName
    # Walk up looking for a sibling include folder that actually has <vector>.
    $probe = $clDirTry
    for ($i = 0; $i -lt 5 -and $probe; $i++) {
        $incTry = Join-Path $probe "include"
        if (Test-Path (Join-Path $incTry "vector")) {
            $clDir = $clDirTry
            $includeDirs += $incTry
            break
        }
        $probe = Split-Path -Parent $probe
    }
    if ($clDir) { break }
}

if (-not $clDir) {
    Fail "no C++ compiler with a usable STL was found. Install the Desktop development with C++ workload, or MSYS2 with the mingw-w64 toolchain."
}

Write-Host "  compiler   $clDir"

# the UCRT / Windows SDK headers, if this toolset wants a separate SDK
#
# Same story as the compiler: probe the layouts that exist before sweeping the
# disk. The ScopeCppSDK toolset keeps them under <vc15>\SDK\include, a full VS
# install under ...\Windows Kits\10\Include\<ver>.
$sdkInclude = @()
$probe = $clDir
for ($i = 0; $i -lt 6 -and $probe; $i++) {
    foreach ($candidate in @(
        (Join-Path $probe "SDK\include"),
        (Join-Path $probe "include"),
        (Join-Path $probe "..\SDK\include")
    )) {
        if ((Test-Path (Join-Path $candidate "ucrt\stdio.h")) -and
            (Test-Path (Join-Path $candidate "shared\winapifamily.h")) -and
            (Test-Path (Join-Path $candidate "um\windows.h"))) {
            $sdkInclude = @(
                (Join-Path $candidate "ucrt"),
                (Join-Path $candidate "shared"),
                (Join-Path $candidate "um")
            )
            break
        }
    }
    if ($sdkInclude.Count -gt 0) { break }
    $probe = Split-Path -Parent $probe
}

if ($sdkInclude.Count -gt 0) {
    foreach ($dir in $sdkInclude) {
        if ($includeDirs -notcontains $dir) { $includeDirs += $dir }
    }
} else {
    foreach ($sdkRoot in $roots) {
        Get-ChildItem -Path $sdkRoot -Recurse -Depth 10 -Filter "ucrt" -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path (Join-Path $_.FullName "stdio.h") } |
            ForEach-Object { if ($includeDirs -notcontains $_.FullName) { $includeDirs += $_.FullName } }
        Get-ChildItem -Path $sdkRoot -Recurse -Depth 10 -Filter "shared" -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path (Join-Path $_.FullName "winapifamily.h") } |
            ForEach-Object { if ($includeDirs -notcontains $_.FullName) { $includeDirs += $_.FullName } }
        Get-ChildItem -Path $sdkRoot -Recurse -Depth 10 -Filter "um" -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path (Join-Path $_.FullName "windows.h") } |
            ForEach-Object { if ($includeDirs -notcontains $_.FullName) { $includeDirs += $_.FullName } }
    }
}

# the CRT import libraries
#
# These are not always at the same depth as the headers, and not always in the
# same subtree: a full VS install keeps them under VC\Tools\MSVC\<ver>\lib, the
# ScopeCppSDK toolset keeps them under VC\lib and SDK\lib. So walk up from the
# headers we already found and take any sibling lib folder, then sweep wider.

function Add-LibDir([string]$dir) {
    if ((Test-Path (Join-Path $dir "msvcprt.lib")) -or
        (Test-Path (Join-Path $dir "ucrt.lib")) -or
        (Test-Path (Join-Path $dir "libcmt.lib"))) {
        if ($libDirs -notcontains $dir) { $script:libDirs += $dir }
    }
}

foreach ($inc in $includeDirs) {
    $probe = $inc
    for ($i = 0; $i -lt 5 -and $probe; $i++) {
        Add-LibDir (Join-Path $probe "lib")
        Add-LibDir (Join-Path $probe "lib\x64")
        $probe = Split-Path -Parent $probe
    }
}

if ($libDirs.Count -eq 0) {
    foreach ($sdkRoot in $roots) {
        Get-ChildItem -Path $sdkRoot -Recurse -Depth 10 -Filter "msvcprt.lib" -ErrorAction SilentlyContinue |
            ForEach-Object { Add-LibDir $_.DirectoryName }
        Get-ChildItem -Path $sdkRoot -Recurse -Depth 10 -Filter "ucrt.lib" -ErrorAction SilentlyContinue |
            ForEach-Object { Add-LibDir $_.DirectoryName }
    }
}

if ($includeDirs.Count -eq 0) { Fail "found a compiler but no headers" }
if ($libDirs.Count -eq 0) { Fail "found a compiler but no CRT import libraries" }

Write-Host "  includes   $($includeDirs.Count) dirs"
Write-Host "  libs       $($libDirs.Count) dirs"

# ------------------------------------------------------------------- shims --

# Two headers the recorder includes that this repository cannot supply on its
# own: spdlog (a submodule, empty here) and, on toolchains older than VS2019,
# <filesystem> (which only existed as std::experimental). Both are generated
# into a throwaway folder, so nothing in src/ is ever modified for a test.

$shim = Join-Path $build "shim"
New-Item -ItemType Directory -Force -Path (Join-Path $shim "spdlog") | Out-Null

@'
#pragma once
#include <memory>
#include <string>

namespace spdlog {

class Logger {
public:
    template <typename... Args>
    void info(const char *, Args &&...) const {}

    template <typename... Args>
    void error(const char *, Args &&...) const {}

    template <typename... Args>
    void warn(const char *, Args &&...) const {}
};

inline std::shared_ptr<Logger> get(const std::string &) {
    return std::make_shared<Logger>();
}

} // namespace spdlog
'@ | Set-Content -Path (Join-Path $shim "spdlog\spdlog.h") -Encoding ASCII

# Probe for a real std::filesystem by compiling a one-liner. If it fails, the
# toolset predates C++17's filesystem and the recorder needs an alias.
$probe = Join-Path $build "probe.cpp"
@'
#include <filesystem>
int main() { std::filesystem::path p = "x"; return static_cast<int>(p.string().size()); }
'@ | Set-Content -Path $probe -Encoding ASCII

$env:INCLUDE = ($includeDirs -join ";")
$env:LIB = ($libDirs -join ";")
$env:PATH = "$clDir;$env:PATH"

$probeOut = & cl /nologo /std:c++17 /EHsc /c $probe "/Fo:$build\probe.obj" 2>&1
$hasFilesystem = ($LASTEXITCODE -eq 0)

if ($hasFilesystem) {
    Write-Host "  filesystem std::filesystem"
} else {
    Write-Host "  filesystem std::experimental (shim generated)"
    $realFs = $null
    foreach ($inc in $includeDirs) {
        if (Test-Path (Join-Path $inc "filesystem")) { $realFs = Join-Path $inc "filesystem"; break }
    }
    if (-not $realFs) { Fail "no <filesystem> and no <experimental/filesystem> to fall back to" }
    $realFsForward = $realFs -replace "\\", "/"
    @"
#pragma once
#include "$realFsForward"

namespace std {
namespace filesystem = experimental::filesystem;
}
"@ | Set-Content -Path (Join-Path $shim "filesystem") -Encoding ASCII
}

# ------------------------------------------------------------------- build --

Write-Host ""
Write-Host "== compile"
$exe = Join-Path $build "recorder-harness.exe"
$clArgs = @(
    "/nologo", "/std:c++17", "/EHsc", "/O2", "/W4", "/permissive-",
    "/DWITH_VOICE",
    "/I$shim",
    "/I$srcAudio",
    (Join-Path $here "main.cpp"),
    (Join-Path $srcAudio "recorder.cpp"),
    "/Fe:$exe"
)

$output = & cl @clArgs 2>&1
if ($LASTEXITCODE -ne 0) {
    $output | ForEach-Object { Write-Host "    $_" }
    Fail "the recorder did not compile"
}
$warnings = $output | Where-Object { $_ -match "warning C" }
if ($warnings) {
    $warnings | ForEach-Object { Write-Host "    $_" -ForegroundColor Yellow }
    Fail "$($warnings.Count) warning(s) at /W4 - the build standard is zero"
}
Write-Host "  ok   compiled clean at /W4 /permissive-, zero warnings"

if ($CompileOnly) {
    Write-Host ""
    Write-Host "compiled. no checks run."
    exit 0
}

# -------------------------------------------------------------------- run --

Write-Host ""
Write-Host "== run"
$out = Join-Path $build "out"
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force -Path $out | Out-Null

# Tee-Object on Windows PowerShell 5.1 has no -Encoding and writes UTF-16, so
# the log is written explicitly as UTF-8. verify.py sniffs the BOM either way.
$runOutput = & $exe $out 2>&1
$runExit = $LASTEXITCODE
$runOutput | Out-File -FilePath (Join-Path $out "harness.log") -Encoding utf8
$runOutput | Out-Null
if ($runExit -ne 0) { Fail "the harness crashed" }

$python = (Get-Command python.exe -ErrorAction SilentlyContinue).Source
if (-not $python) {
    foreach ($p in @("C:\Python314\python.exe", "C:\Python313\python.exe", "C:\Python312\python.exe")) {
        if (Test-Path $p) { $python = $p; break }
    }
}
if (-not $python) { Fail "python not found, cannot parse the WAV files" }

Write-Host ""
Write-Host "== verify (python stdlib wave module)"
& $python (Join-Path $here "verify.py") $out
$verifyExit = $LASTEXITCODE

if (-not $Keep) {
    Remove-Item -Recurse -Force $build -ErrorAction SilentlyContinue
}

if ($verifyExit -ne 0) { Fail "the recorded files did not match the format" }

Write-Host ""
Write-Host "all checks green."
