#!/usr/bin/env pwsh
# Guards the two scripts that only run inside MSYS2.
#
#   pwsh tests/buildflags.test.ps1
#
# Why this exists: ci/build-standalone.sh and ci/msys-install-deps.sh cannot be
# executed on this machine - there is no MSYS2, no gcc, no GTK. That makes them
# the least-tested code in the repository and the most expensive to get wrong,
# because the first person to run them waits out a 300 MB pacman download and a
# ten-minute compile before finding out line 51 was wrong.
#
# Everything checked here is a property that is true or false regardless of
# whether MSYS2 is installed: what flags the configure passes, whether the
# tools the build insists on are the tools the installer installs, and whether
# the shell files survive a Windows checkout.
#
# What this cannot check: that the packages still resolve upstream, or that
# GTK actually links. Those need the real machine.

[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here "..")).Path

$build = Join-Path $root "ci\build-standalone.sh"
$install = Join-Path $root "ci\msys-install-deps.sh"
$bundler = Join-Path $root "ci\make-msys2-release.sh"

$checks = 0
$failures = 0

function Ok([string]$label, [bool]$condition, [string]$detail = "") {
    $script:checks++
    if ($condition) {
        Write-Host "  ok   $label"
        return
    }
    $script:failures++
    Write-Host "  FAIL $label" -ForegroundColor Red
    if ($detail) { Write-Host "       $detail" }
}

# Line endings are checked at the byte level. Get-Content normalises, so a CRLF
# script would read back as clean text and pass a text-level check while still
# failing on line 1 inside bash with "bad interpreter: /usr/bin/env bash^M".
function Read-Raw([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    return [System.IO.File]::ReadAllText($path)
}

function Has-Crlf([string]$path) {
    $bytes = [System.IO.File]::ReadAllBytes($path)
    for ($i = 0; $i -lt $bytes.Length - 1; $i++) {
        if ($bytes[$i] -eq 13 -and $bytes[$i + 1] -eq 10) { return $true }
    }
    return $false
}

# Pull the value of a -D flag out of a script's text, so the assertion is about
# the number rather than about the string being present somewhere.
function Get-Define([string]$text, [string]$name) {
    $m = [regex]::Match($text, [regex]::Escape("-D$name") + "=([0-9]+(?:\.[0-9]+)*)")
    if ($m.Success) { return $m.Groups[1].Value }
    return $null
}

$buildText = Read-Raw $build
$installText = Read-Raw $install

Write-Host ""
Write-Host "== the files exist and are readable"

Ok "ci/build-standalone.sh exists" ($null -ne $buildText)
Ok "ci/msys-install-deps.sh exists" ($null -ne $installText)
Ok "ci/make-msys2-release.sh exists" (Test-Path -LiteralPath $bundler)

if ($null -eq $buildText -or $null -eq $installText) {
    Write-Host "  cannot continue without both scripts" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "== they survive a Windows checkout"

# core.autocrlf=true is the Git for Windows default, and it rewrites *.sh on
# checkout unless .gitattributes says otherwise. A CRLF shebang is not a subtle
# failure: bash refuses the file.
Ok "build-standalone.sh has no CRLF" (-not (Has-Crlf $build))
Ok "msys-install-deps.sh has no CRLF" (-not (Has-Crlf $install))

$attrsPath = Join-Path $root ".gitattributes"
$attrs = Read-Raw $attrsPath
Ok ".gitattributes exists" ($null -ne $attrs)
Ok ".gitattributes pins *.sh to LF" ($null -ne $attrs -and $attrs -match '(?m)^\s*\*\.sh\s+.*text\s+eol=lf')

foreach ($pair in @(@("build-standalone.sh", $buildText), @("msys-install-deps.sh", $installText))) {
    $name = $pair[0]
    $text = $pair[1]
    Ok "$name starts with an env shebang" ($text.StartsWith("#!/usr/bin/env bash"))
    Ok "$name sets -euo pipefail" ($text -match '(?m)^set -euo pipefail')
    Ok "$name refuses to run outside UCRT64" ($text -match 'MSYSTEM' -and $text -match 'UCRT64' -and $text -match '\bexit 1\b') `
    "uname reports MINGW64_NT in every environment in this MSYS2 build, so the guard has to read MSYSTEM"
}

Write-Host ""
Write-Host "== the CMake 4 policy floor"

# subprojects/ixwebsocket pins cmake_minimum_required(VERSION 3.4.1), and CMake
# 4.0 turned that from a deprecation into a hard configure error. MSYS2 ships
# cmake 4.5.1 and has no ixwebsocket package, so find_package(IXWebSocket QUIET)
# always fails and the submodule path always runs. Reproduced on this machine
# with cmake 4.4.3: without the flag, configure exits 1 with
# "Compatibility with CMake < 3.5 has been removed from CMake"; with it,
# configure completes.
$policy = Get-Define $buildText "CMAKE_POLICY_VERSION_MINIMUM"
Ok "configure passes -DCMAKE_POLICY_VERSION_MINIMUM" ($null -ne $policy) `
    "installer ships cmake 4.x, which hard-errors on the ixwebsocket minimum"

$policyOk = $false
if ($null -ne $policy) {
    $parts = $policy.Split(".")
    $major = [int]$parts[0]
    $minor = if ($parts.Length -gt 1) { [int]$parts[1] } else { 0 }
    $policyOk = ($major -gt 3) -or ($major -eq 3 -and $minor -ge 5)
}
Ok "the policy floor is at least 3.5" $policyOk `
    "got '$policy': CMake 4 rejects anything below 3.5"

Ok "the flag is on the same cmake invocation as -S" `
    ($buildText -match '(?s)cmake\s+-S\s+"\$ROOT".*?CMAKE_POLICY_VERSION_MINIMUM') `
    "a flag on a different command line does nothing"

# Documentation rot: the comment has to name the reason, or the next person
# deletes the flag as cargo cult and the build breaks for them instead.
Ok "the comment names ixwebsocket" ($buildText -match 'ixwebsocket') `
    "the reason is a specific submodule, not CMake in general"

Ok "the comment records the CMake version that removed it" ($buildText -match '4\.0') `
    "so the flag can be dropped when the submodule catches up"

Write-Host ""
Write-Host "== the preflight tools are the tools the installer installs"

# build-standalone.sh exits before configuring if any of these is missing. Each
# one therefore has to arrive from a package in the installer, or the loop is
# guarding against a tool nothing ever provides.
$forBlock = [regex]::Match($buildText, '(?s)for tool in ([^;]+);\s*do')
$tools = @()
if ($forBlock.Success) {
    $tools = $forBlock.Groups[1].Value.Trim() -split '\s+'
}
Ok "the preflight tool list was found" ($tools.Count -gt 0) "could not parse 'for tool in ...'"

# tool -> the pacman package (or base MSYS2 component) that provides it.
# pkgconf is the package; pkg-config is the binary it installs.
#
# The prefix is ucrt, not mingw: the mingw64 repository is down to 837 packages
# and has lost gtkmm3, libhandy, libsodium, nlohmann-json and sqlite3 entirely.
$provides = @{
    "git"        = "git"
    "cmake"      = "mingw-w64-ucrt-x86_64-cmake"
    "ninja"      = "mingw-w64-ucrt-x86_64-ninja"
    "pkg-config" = "mingw-w64-ucrt-x86_64-pkgconf"
    "gcc"        = "mingw-w64-ucrt-x86_64-toolchain"
    "rustc"      = "mingw-w64-ucrt-x86_64-rust"
}

foreach ($tool in $tools) {
    if (-not $provides.ContainsKey($tool)) {
        Ok "$tool has a known provider" $false "no mapping for '$tool' - add one to this test"
        continue
    }
    $pkg = $provides[$tool]
    Ok "$tool is installed by $pkg" ($installText -match [regex]::Escape($pkg)) `
        "build-standalone.sh refuses to run without $tool, but nothing installs $pkg"
}

Write-Host ""
Write-Host "== the installer's package list is well formed"

# Every argument to the single pacman call. A trailing backslash continuation
# means the list spans lines, so match the whole statement.
$pacmanBlock = [regex]::Match($installText, '(?s)pacman\s+-S\b(.*?)(?:\r?\n[^\s\\]|\r?\n\r?\n|$)')
$packages = @()
if ($pacmanBlock.Success) {
    $packages = [regex]::Matches($pacmanBlock.Groups[1].Value, '(?m)^\s*(mingw-w64-ucrt-x86_64-[a-z0-9._+-]+|[a-z0-9._+-]+)\s*\\?\s*$') |
        ForEach-Object { $_.Groups[1].Value }
}
Ok "the pacman package list was found" ($packages.Count -ge 10) "parsed $($packages.Count) entries"

$dupes = $packages | Group-Object | Where-Object { $_.Count -gt 1 } | ForEach-Object { $_.Name }
Ok "no duplicate packages" ($dupes.Count -eq 0) ($dupes -join ", ")

# A name with a version or an arch suffix is a typo, not a package.
$suffixed = $packages | Where-Object { $_ -match '(-[0-9]|\.[0-9]|x86_64$)' -and $_ -notmatch '^mingw-w64-ucrt-x86_64-' }
Ok "no package carries a version or stray architecture" ($suffixed.Count -eq 0) ($suffixed -join ", ")

$notMingw = $packages | Where-Object { $_ -notmatch '^mingw-w64-ucrt-x86_64-' -and $_ -notin @("git", "unzip") }
Ok "the only MSYS packages are git and unzip" ($notMingw.Count -eq 0) `
    "MSYS-provided: $($notMingw -join ', ') - these live in a different prefix and are not on the UCRT64 pkg-config path"

# The toolchain is a pacman group, not a package: it has no entry in the
# mingw index and pacman resolves it from /groups instead. Verified
# against packages.msys2.org - the group page lists it, the package page 404s.
Ok "the toolchain is requested as a group member name" ($packages -contains "mingw-w64-ucrt-x86_64-toolchain") `
    "replacing it with individual compilers would quietly drop the linker and windres"

Write-Host ""
Write-Host "== the build script calls what it says it calls"

Ok "configure uses the Ninja generator" ($buildText -match '-G Ninja')
Ok "the build step uses --parallel" ($buildText -match 'cmake --build .*--parallel')
Ok "the bundler is invoked by path relative to the script" ($buildText -match 'ci/make-msys2-release\.sh') `
    "so the script works from any working directory"

# Two -1s compare as "in order", which is how this passed while the line was
# deleted. Both have to exist before their order means anything.
$idxSubmodule = $buildText.IndexOf('git submodule update')
$idxConfigure = $buildText.IndexOf('cmake -S ')
$submoduleInitOk = ($idxSubmodule -ge 0) -and ($idxConfigure -ge 0) -and ($idxSubmodule -lt $idxConfigure)
Ok "submodules are initialised before configuring" $submoduleInitOk `
    "configuring against empty submodule folders fails three layers deep"
Ok "CLEAN=1 wipes the build directory" ($buildText -match 'rm -rf "\$BUILD"')
Ok "a Release build is requested" ($buildText -match '-DCMAKE_BUILD_TYPE=Release')

Write-Host ""
Write-Host "== summary"
Write-Host "  checks: $checks   failures: $failures"
if ($failures -gt 0) {
    Write-Host "  FAILED" -ForegroundColor Red
    exit 1
}
Write-Host "  all green" -ForegroundColor Green
exit 0
