#!/usr/bin/env pwsh
# Runs the launcher the bundler generates, on this machine, without building
# anything.
#
#   pwsh tests/launcher.test.ps1
#   pwsh tests/launcher.test.ps1 -Keep
#
# Why this exists: ci/README.md says the bundle has never been executed, and the
# parts of it that only exist on a stranger's machine are unproven. run.bat is
# the whole delivery mechanism - if it is wrong, the app opens with no icons, no
# fonts, a light theme, or not at all - and it is pure cmd.exe, which is the one
# part of the pipeline that does not need MSYS2.
#
# The bytes tested are read out of ci/make-msys2-release.sh itself, heredoc and
# all, then put through the same two sed substitutions the bundler does. Nothing
# is retyped, so this cannot drift into testing a launcher that is not the one
# that ships.
#
# The one line that is replaced is the final `start "" "%~dp0abaddon.exe" %*`,
# because there is no abaddon.exe to start. It is swapped for a probe script
# that dumps the working directory and the environment. That means this proves
# every set line, the cd, and the quoting of %~dp0 - everything except the app
# actually starting, which no test on this machine can reach.

[CmdletBinding()]
param(
    [switch]$Keep
)

$ErrorActionPreference = "Continue"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here "..")).Path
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

function Fail([string]$message) {
    Write-Host "  FAIL $message" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "== the dependency list"

# Every package CMakeLists.txt marks REQUIRED has to be installed by the
# installer. It is easy to add a find_package and forget the pacman line, and
# the failure then shows up as a configure error on a machine that is not this
# one. The mapping is explicit so an unmapped dependency fails here rather than
# being silently assumed to come in with something else.
$cmake = Get-Content -LiteralPath (Join-Path $root "CMakeLists.txt") -Raw
$installer = Get-Content -LiteralPath (Join-Path $root "ci\msys-install-deps.sh") -Raw

$provides = @{
    "gtkmm"         = "mingw-w64-ucrt-x86_64-gtkmm3"
    "libhandy"      = "mingw-w64-ucrt-x86_64-libhandy"
    "libhandy-1"    = "mingw-w64-ucrt-x86_64-libhandy"
    "SQLite3"       = "mingw-w64-ucrt-x86_64-sqlite"
    "spdlog"        = "mingw-w64-ucrt-x86_64-spdlog"
    "nlohmann_json" = "mingw-w64-ucrt-x86_64-nlohmann-json"
    "ZLIB"          = "mingw-w64-ucrt-x86_64-zlib"
    "OpenSSL"       = "mingw-w64-ucrt-x86_64-openssl"
    "Opus"          = "mingw-w64-ucrt-x86_64-opus"
    "libsodium"     = "mingw-w64-ucrt-x86_64-libsodium"
    "Threads"       = "mingw-w64-ucrt-x86_64-toolchain"
    # asked for without REQUIRED, but linked unconditionally, so it is required
    # in practice and the reverse check should not call it dead weight
    "CURL"          = "mingw-w64-ucrt-x86_64-curl"
}

# Not dependencies of the build, so CMakeLists.txt has no reason to name them.
$buildOnly = @(
    "mingw-w64-ucrt-x86_64-toolchain",
    "mingw-w64-ucrt-x86_64-cmake",
    "mingw-w64-ucrt-x86_64-ninja",
    "mingw-w64-ucrt-x86_64-pkgconf",
    "mingw-w64-ucrt-x86_64-rust",
    "mingw-w64-ucrt-x86_64-ca-certificates"
)

$required = New-Object System.Collections.Generic.List[string]
foreach ($m in [regex]::Matches($cmake, 'find_package\(\s*([A-Za-z0-9_\-]+)[^)]*?\bREQUIRED\b')) {
    $required.Add($m.Groups[1].Value)
}
foreach ($m in [regex]::Matches($cmake, 'pkg_check_modules\(\s*([A-Za-z0-9_\-]+)[^)]*?\bREQUIRED\b')) {
    $required.Add($m.Groups[1].Value)
}

Ok "CMakeLists.txt names its required dependencies" ($required.Count -ge 8) "found $($required.Count)"

$unmapped = @($required | Where-Object { -not $provides.ContainsKey($_) })
Ok "every required dependency has a known package" ($unmapped.Count -eq 0) ("no mapping for: " + ($unmapped -join ", "))

$notInstalled = @()
foreach ($name in $required) {
    if (-not $provides.ContainsKey($name)) { continue }
    $package = $provides[$name]
    if (-not $installer.Contains($package)) { $notInstalled += "$name -> $package" }
}
Ok "the installer installs every one of them" ($notInstalled.Count -eq 0) ("missing: " + ($notInstalled -join ", "))

# And the reverse: a package in the list that nothing asks for is either dead
# weight or a dependency somebody forgot to document.
$listed = @([regex]::Matches($installer, 'mingw-w64-ucrt-x86_64-[a-z0-9\-]+') | ForEach-Object { $_.Value } | Sort-Object -Unique)
$unused = @($listed | Where-Object { $provides.Values -notcontains $_ -and $buildOnly -notcontains $_ })
Ok "nothing is installed that CMake does not ask for" ($unused.Count -eq 0) ("extra: " + ($unused -join ", "))

Write-Host ""
Write-Host "== the launcher as written"

if (-not (Test-Path $bundler)) { Fail "no bundler at $bundler" }

$lines = @(Get-Content -LiteralPath $bundler)
$start = -1
$end = -1
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($start -lt 0 -and $lines[$i] -match 'cat > "\$OUT/run\.bat" <<''BAT''') {
        $start = $i + 1
        continue
    }
    if ($start -ge 0 -and $lines[$i] -eq "BAT") {
        $end = $i
        break
    }
}

Ok "the launcher heredoc is in the bundler" ($start -ge 0 -and $end -gt $start) "could not find the <<'BAT' block"
if ($start -lt 0 -or $end -le $start) { exit 1 }

$template = @($lines[$start..($end - 1)])
$joined = $template -join "`n"

foreach ($required in @(
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'set "PATH=%~dp0;%PATH%"',
    'set "GDK_PIXBUF_MODULEDIR=%~dp0lib\gdk-pixbuf-2.0\PIXBUF_VERSION\loaders"',
    'set "GDK_PIXBUF_MODULE_FILE=%~dp0lib\gdk-pixbuf-2.0\loaders.cache"',
    'set "GSETTINGS_SCHEMA_DIR=%~dp0share\glib-2.0\schemas"',
    'set "GTK_THEME=Abaddon-THEME"',
    'set "SSL_CERT_FILE=%~dp0etc\ssl\certs\ca-bundle.crt"',
    'set "XDG_DATA_DIRS=%~dp0share"',
    'set "XDG_CONFIG_DIRS=%~dp0etc"'
)) {
    Ok "the launcher sets: $($required.Split('=')[0])" ($joined.Contains($required)) "missing line"
}

$last = $template[$template.Count - 1].Trim()
Ok "the last line starts the exe from the bundle" ($last -eq 'start "" "%~dp0abaddon.exe" %*') "got: $last"
Ok "the launcher forwards its arguments" ($last.EndsWith('%*')) "run.bat --stylebook has to reach the exe"
Ok "the console launcher forwards them too" (($lines -join "`n") -match '"%~dp0abaddon\.exe" %\* 2>&1') "run-console.bat --stylebook has to reach the exe"

# ---- substitute exactly as the bundler does --------------------------------

$theme = "onyx"
$pixbufVersion = "2.42.0"

$launcher = $joined -replace "Abaddon-THEME", "Abaddon-$theme"
$launcher = $launcher -replace "PIXBUF_VERSION", $pixbufVersion

Ok "no Abaddon-THEME placeholder survived" (-not $launcher.Contains("Abaddon-THEME")) ""
Ok "no PIXBUF_VERSION placeholder survived" (-not $launcher.Contains("PIXBUF_VERSION")) ""

# The bundler converts both launchers to CRLF itself. cmd.exe tolerates LF until
# it does not, and this file has no other form of delivery, so CRLF is part of
# the contract.
$crlf = $launcher -replace "`r?`n", "`r`n"

# ---- a fake bundle ---------------------------------------------------------

$bundle = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-launch-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$elsewhere = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-elsewhere-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$app = Join-Path $bundle "app"

try {
    New-Item -ItemType Directory -Force -Path $app | Out-Null
    New-Item -ItemType Directory -Force -Path $elsewhere | Out-Null

    # Every path run.bat names has to exist, or "the target exists" proves
    # nothing but that the variable is a string.
    foreach ($dir in @(
        "lib\gdk-pixbuf-2.0\$pixbufVersion\loaders",
        "share\glib-2.0\schemas",
        "share\themes\Abaddon-$theme\gtk-3.0",
        "etc\gtk-3.0",
        "etc\ssl\certs"
    )) {
        New-Item -ItemType Directory -Force -Path (Join-Path $app $dir) | Out-Null
    }

    Set-Content -LiteralPath (Join-Path $app "lib\gdk-pixbuf-2.0\loaders.cache") -Value "# cache" -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $app "share\glib-2.0\schemas\gschemas.compiled") -Value "x" -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $app "share\themes\Abaddon-$theme\gtk-3.0\gtk.css") -Value "/* x */" -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $app "etc\ssl\certs\ca-bundle.crt") -Value "x" -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $app "etc\gtk-3.0\settings.ini") -Value "[Settings]`ngtk-theme-name=Abaddon-$theme`ngtk-application-prefer-dark-theme=1`n" -Encoding ASCII

    # The probe replaces the start line. It records cwd and the environment with
    # the same cmd.exe that would have run the real launcher.
    $probe = @(
        "@echo off",
        "cd > `"%~dp0cwd.txt`"",
        "set > `"%~dp0env.txt`"",
        "exit /b 0"
    ) -join "`r`n"
    Set-Content -LiteralPath (Join-Path $app "probe.bat") -Value $probe -Encoding ASCII -NoNewline

    $runBat = $crlf -replace [regex]::Escape('start "" "%~dp0abaddon.exe" %*'), 'call "%~dp0probe.bat"'

    # ASCII, no BOM. A BOM in front of "echo off" is a cmd.exe parse error on
    # the first line, and the bundler writes this through a heredoc so it never
    # has one.
    [System.IO.File]::WriteAllText((Join-Path $app "run.bat"), $runBat, [System.Text.Encoding]::ASCII)

    $bytes = [System.IO.File]::ReadAllBytes((Join-Path $app "run.bat"))
    Ok "no UTF-8 BOM in run.bat" (-not ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)) "a BOM breaks the first line"
    Ok "run.bat is CRLF" ($runBat.Contains("`r`n") -and -not ($runBat -match "(?<!`r)`n")) "cmd.exe tolerates LF until it does not"

    Write-Host ""
    Write-Host "== running it from somewhere else"

    # Launched from an unrelated directory, which is what a shortcut or a
    # download-to-Desktop does.
    $cmd = Join-Path $env:SystemRoot "System32\cmd.exe"
    Push-Location $elsewhere
    try {
        & $cmd /c "`"$(Join-Path $app 'run.bat')`"" 2>&1 | Out-Null
        $launchExit = $LASTEXITCODE
    } finally {
        Pop-Location
    }

    Ok "cmd.exe accepted the batch" ($launchExit -eq 0) "exit $launchExit"

    $cwdFile = Join-Path $app "cwd.txt"
    $envFile = Join-Path $app "env.txt"

    Ok "the launcher reached its last line" ((Test-Path $cwdFile) -and (Test-Path $envFile)) "no probe output - the batch died before the end"

    if ((Test-Path $cwdFile) -and (Test-Path $envFile)) {
        $cwd = (Get-Content -LiteralPath $cwdFile -Raw).Trim()
        Ok "it cd'd into the bundle" (($cwd.TrimEnd("\").ToLowerInvariant()) -eq ($app.TrimEnd("\").ToLowerInvariant())) "cwd was $cwd"

        $captured = @{}
        foreach ($line in Get-Content -LiteralPath $envFile) {
            if ($line -match '^([^=]+)=(.*)$') { $captured[$Matches[1]] = $Matches[2] }
        }
        Ok "the environment came through" ($captured.Count -gt 5) "only $($captured.Count) variables"

        $pathFirst = ($captured["Path"] -split ";" | Where-Object { $_ } | Select-Object -First 1)
        Ok "the bundle is first on PATH" (($pathFirst.TrimEnd("\").ToLowerInvariant()) -eq ($app.TrimEnd("\").ToLowerInvariant())) "first entry was $pathFirst"

        foreach ($pair in @(
            @("GDK_PIXBUF_MODULEDIR", "lib\gdk-pixbuf-2.0\$pixbufVersion\loaders"),
            @("GDK_PIXBUF_MODULE_FILE", "lib\gdk-pixbuf-2.0\loaders.cache"),
            @("GSETTINGS_SCHEMA_DIR", "share\glib-2.0\schemas"),
            @("SSL_CERT_FILE", "etc\ssl\certs\ca-bundle.crt"),
            @("XDG_DATA_DIRS", "share"),
            @("XDG_CONFIG_DIRS", "etc")
        )) {
            $name = $pair[0]
            $want = Join-Path $app $pair[1]
            $got = $captured[$name]
            $same = $got -and (($got.TrimEnd("\").ToLowerInvariant()) -eq ($want.TrimEnd("\").ToLowerInvariant()))
            Ok "$name points into the bundle" $same "got: $got"
            Ok "$name target exists" ($got -and (Test-Path -LiteralPath $got)) "missing: $got"
        }

        Ok "GTK_THEME names the bundled theme" ($captured["GTK_THEME"] -eq "Abaddon-$theme") "got: $($captured['GTK_THEME'])"

        # These two must agree, or GTK looks for a theme the bundle does not
        # have and falls back to Adwaita without saying so.
        $ini = Get-Content -LiteralPath (Join-Path $app "etc\gtk-3.0\settings.ini") -Raw
        Ok "settings.ini agrees with GTK_THEME" ($ini -match "gtk-theme-name=Abaddon-$theme") "the two disagree"

        # GTK only reads etc/ because XDG_CONFIG_DIRS says so; its compiled-in
        # sysconfdir is <prefix>/etc, not the bundle root.
        $iniViaEnv = Join-Path $captured["XDG_CONFIG_DIRS"] "gtk-3.0\settings.ini"
        Ok "XDG_CONFIG_DIRS leads to settings.ini" (Test-Path -LiteralPath $iniViaEnv) "would not be read: $iniViaEnv"
    }
} finally {
    if ($Keep) {
        Write-Host ""
        Write-Host "kept: $bundle"
    } else {
        Remove-Item -Recurse -Force $bundle -ErrorAction SilentlyContinue
        Remove-Item -Recurse -Force $elsewhere -ErrorAction SilentlyContinue
    }
}

Write-Host ""
Write-Host "checks: $checks   failures: $failures"
if ($failures -ne 0) { exit 1 }
