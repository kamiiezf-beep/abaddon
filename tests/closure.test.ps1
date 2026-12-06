#!/usr/bin/env pwsh
# Checks the bundler's dependency logic without building anything.
#
#   pwsh tests/closure.test.ps1
#
# ci/make-msys2-release.sh copies the transitive closure of `ldd` on the exe.
# The selection used to be `awk '/=> \/mingw64/ { print $3 }'`, which copies
# what it recognises and silently ignores the rest. A dependency that resolves
# to /usr/bin/msys-2.0.dll would therefore be dropped without a word, the build
# would succeed, the bundle would look complete, and the app would die on a
# clean machine with a dialog box naming a DLL.
#
# The selection now goes through ci/classify-ldd.sh, which classifies every line
# and exits non-zero on anything it cannot place. That script is pure POSIX
# shell, so it can be executed here with synthetic ldd output - no MSYS2, no
# compiler, no Windows DLL actually involved.
#
# bash comes from Git for Windows, which this repository already requires: the
# patch suite shells out to git.

[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here "..")).Path
$classifier = Join-Path $root "ci\classify-ldd.sh"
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

function Find-Bash {
    $candidates = @()
    $onPath = Get-Command bash.exe -ErrorAction SilentlyContinue
    if ($onPath) { $candidates += $onPath.Source }
    $git = Get-Command git.exe -ErrorAction SilentlyContinue
    if ($git) {
        $gitRoot = Split-Path (Split-Path $git.Source)
        $candidates += (Join-Path $gitRoot "bin\bash.exe")
        $candidates += (Join-Path $gitRoot "usr\bin\bash.exe")
    }
    $candidates += "C:\Program Files\Git\bin\bash.exe"
    $candidates += "C:\Program Files\Git\usr\bin\bash.exe"
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    return $null
}

Write-Host ""
Write-Host "== the shell"

if (-not (Test-Path -LiteralPath $classifier)) { Fail "no classifier at $classifier" }

$bash = Find-Bash
if (-not $bash) {
    Fail "no bash.exe found - git for windows ships one, and this repository needs git"
}
Write-Host "  using $bash"

# Both scripts are bash, and a syntax error in either is invisible until the
# build is already running on a machine that has MSYS2.
foreach ($script in @($classifier, $bundler)) {
    $name = Split-Path -Leaf $script
    $out = & $bash -n $script 2>&1
    Ok "$name parses" ($LASTEXITCODE -eq 0) ($out -join "`n")
}

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-ldd-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $temp | Out-Null

# Runs the classifier over the given text. LF only, because that is what ldd
# produces; a CRLF fixture is a separate check.
function Invoke-Classifier([string]$text, [switch]$Crlf, [switch]$NoTrailingNewline) {
    $file = Join-Path $temp "ldd-$([guid]::NewGuid().ToString('N').Substring(0,6)).txt"
    $body = if ($Crlf) { $text -replace "`r?`n", "`r`n" } else { $text -replace "`r`n", "`n" }
    # A real ldd always ends its output with a newline. The classifier also has
    # to survive a final line without one, which is checked separately.
    if (-not $NoTrailingNewline -and -not $body.EndsWith("`n")) {
        $body += if ($Crlf) { "`r`n" } else { "`n" }
    }
    [System.IO.File]::WriteAllText($file, $body, [System.Text.Encoding]::ASCII)

    $unixFile = $file.Replace("\", "/")
    $unixScript = $classifier.Replace("\", "/")
    $output = & $bash -c "bash '$unixScript' < '$unixFile'; echo `"EXIT=`$?`"" 2>&1

    $lines = @()
    $exit = -1
    foreach ($line in $output) {
        if ($line -match '^EXIT=(\d+)$') { $exit = [int]$Matches[1]; continue }
        $lines += [string]$line
    }
    return [pscustomobject]@{ Lines = $lines; Exit = $exit }
}

function Kind([object]$result, [string]$kind) {
    return @($result.Lines | Where-Object { $_ -like "$kind`t*" })
}

try {
    Write-Host ""
    Write-Host "== a clean closure"

    # /ucrt64 is the prefix the build actually uses: the mingw64 repository has
    # lost gtkmm3, libhandy, libsodium, nlohmann-json and sqlite3, so MSYS2's
    # UCRT64 environment is the only one that can still build this.
    $good = @(
        "`tlibgcc_s_seh-1.dll => /ucrt64/bin/libgcc_s_seh-1.dll (0x7ffd0001)",
        "`tlibgtk-3-0.dll => /ucrt64/bin/libgtk-3-0.dll (0x7ffd0002)",
        "`tlibglib-2.0-0.dll => /ucrt64/bin/libglib-2.0-0.dll (0x7ffd0003)",
        "`tKERNEL32.dll => C:\WINDOWS\system32\KERNEL32.dll (0x7ffd0004)",
        "`tntdll.dll => /c/WINDOWS/SYSTEM32/ntdll.dll (0x7ffd0005)"
    ) -join "`n"

    $result = Invoke-Classifier $good
    Ok "a ucrt64-only closure is accepted" ($result.Exit -eq 0) "exit $($result.Exit)"

    $copied = Kind $result "copy"
    Ok "the three toolchain dlls are copied" ($copied.Count -eq 3) "got $($copied.Count)"

    # The bundler takes the second column of a copy line as the source path.
    $first = ($copied | Select-Object -First 1)
    Ok "a copy line carries the resolved path" ($first -like "*`t/ucrt64/bin/libgcc_s_seh-1.dll") "got: $first"

    $system = Kind $result "system"
    Ok "the two Windows dlls are skipped" ($system.Count -eq 2) "got $($system.Count)"
    Ok "a backslash drive path is a Windows dll" (@($system | Where-Object { $_ -like "*KERNEL32*" }).Count -eq 1) "KERNEL32 not classified as system"
    Ok "an msys /c/ path is a Windows dll" (@($system | Where-Object { $_ -like "*ntdll*" }).Count -eq 1) "ntdll not classified as system"

    # The other two mingw prefixes stay copyable, so an old bundle or a build
    # that switches back does not start failing for no reason.
    foreach ($prefix in @("/mingw64", "/clang64")) {
        $result = Invoke-Classifier "`tlibgtk-3-0.dll => $prefix/bin/libgtk-3-0.dll (0x1)"
        Ok "$prefix is still copyable" ((Kind $result "copy").Count -eq 1) "exit $($result.Exit)"
    }

    Write-Host ""
    Write-Host "== what used to slip through"

    $notFound = "`tlibfoo.dll => not found"
    $result = Invoke-Classifier $notFound
    Ok "an unresolved dll fails the closure" ($result.Exit -ne 0) "exit $($result.Exit)"
    Ok "it is reported as missing" ((Kind $result "missing").Count -eq 1) ($result.Lines -join "; ")

    # The one that matters most: ldd resolved it, so the old "not found" guard
    # was happy, and the old awk selector dropped it because it is not under
    # /mingw64. That is a bundle that looks complete and cannot start.
    $runtime = "`tmsys-2.0.dll => /usr/bin/msys-2.0.dll (0x7ffd0006)"
    $result = Invoke-Classifier $runtime
    Ok "an msys runtime dependency fails the closure" ($result.Exit -ne 0) "exit $($result.Exit)"
    Ok "it is reported as runtime" ((Kind $result "runtime").Count -eq 1) ($result.Lines -join "; ")
    Ok "it is never copied" ((Kind $result "copy").Count -eq 0) "a runtime dll was marked for copying"

    $unknown = "`tlibweird.so => /opt/foo/libweird.so (0x7ffd0007)"
    $result = Invoke-Classifier $unknown
    Ok "a dependency from nowhere fails the closure" ($result.Exit -ne 0) "exit $($result.Exit)"
    Ok "it is reported as unknown" ((Kind $result "unknown").Count -eq 1) ($result.Lines -join "; ")

    # Reporting only the first problem makes a fixable build look unfixable.
    $messy = @(
        "`tlibgcc_s_seh-1.dll => /mingw64/bin/libgcc_s_seh-1.dll (0x1)",
        "`tlibfoo.dll => not found",
        "`tmsys-2.0.dll => /usr/bin/msys-2.0.dll (0x2)",
        "`tlibweird.so => /opt/foo/libweird.so (0x3)"
    ) -join "`n"
    $result = Invoke-Classifier $messy
    Ok "every problem is reported, not just the first" (
        (Kind $result "missing").Count -eq 1 -and
        (Kind $result "runtime").Count -eq 1 -and
        (Kind $result "unknown").Count -eq 1
    ) ($result.Lines -join "; ")

    Write-Host ""
    Write-Host "== the boring inputs"

    $result = Invoke-Classifier ""
    Ok "empty input is accepted" ($result.Exit -eq 0) "exit $($result.Exit)"
    Ok "empty input produces nothing" ($result.Lines.Count -eq 0) ($result.Lines -join "; ")

    $noise = @(
        "`tlinux-vdso.so.1 (0x00007ffd)",
        "`t/lib/x86_64-linux-gnu/libc.so.6 (0x00007f0001)",
        "some banner line",
        "`tlibgcc_s_seh-1.dll => /mingw64/bin/libgcc_s_seh-1.dll (0x1)"
    ) -join "`n"
    $result = Invoke-Classifier $noise
    Ok "lines without a => are ignored" ($result.Exit -eq 0) "exit $($result.Exit)"
    Ok "only the one real dependency is copied" ((Kind $result "copy").Count -eq 1) ($result.Lines -join "; ")

    # ldd output goes through a pipe, and a CRLF fixture must not turn every
    # path into "unknown" - which is what happens if the \r is left on the line.
    $result = Invoke-Classifier $good -Crlf
    Ok "a CRLF closure classifies the same" ($result.Exit -eq 0 -and (Kind $result "copy").Count -eq 3) "exit $($result.Exit), $(Kind $result 'copy').Count copies"

    # `read` returns false at EOF even when it filled the variable, so the naive
    # loop drops the last line. That silently lost a dependency.
    $result = Invoke-Classifier "`tlibfoo.dll => not found" -NoTrailingNewline
    Ok "a last line with no newline is still read" ((Kind $result "missing").Count -eq 1) ($result.Lines -join "; ")
    Ok "a last line with no newline still fails" ($result.Exit -ne 0) "exit $($result.Exit)"

    Write-Host ""
    Write-Host "== the bundler actually uses it"

    $text = Get-Content -LiteralPath $bundler -Raw
    Ok "the bundler calls the classifier" ($text -match 'classify-ldd\.sh') "the classifier is not wired in"
    Ok "the bundler stops when classification fails" ($text -match 'if ! decisions=') "a failed closure does not stop the build"
    Ok "the old pattern-and-ignore selector is gone" ($text -notmatch "awk '/=> \\\\/mingw64/") "the silent selector is still there"
    Ok "the bundler copies only lines marked copy" ($text -match '\$kind" = "copy"') "it copies something the classifier did not approve"

    # Icons: the relative-path trick only works if the tool echoes its argument.
    Ok "an absolute loaders cache stops the build" ($text -match 'loaders cache contains absolute paths') "nothing guards the loaders cache"
    # Two version folders means copying loaders that do not match the library.
    Ok "more than one gdk-pixbuf version stops the build" ($text -match 'more than one gdk-pixbuf version') "no version guard"
    # A loader is a plugin, so ldd on the exe never reaches its dependencies.
    # This was a real shipped bug: pixbufloader_svg.dll landed in the bundle with
    # librsvg missing, and GTK aborted on the first icon-theme icon it needed.
    Ok "the closure is a function, not an inline loop" ($text -match 'collect_deps\(\)') "the loader pass cannot reuse the exe pass"
    Ok "the closure is run over the image loaders" ($text -match 'collect_deps "\$OUT"/lib/gdk-pixbuf-2\.0/') "loader dependencies are never copied"
    Ok "an unresolved loader import stops the build" ($text -match "ldd .*not found|grep -q 'not found'") "nothing verifies the loaders actually load"
} finally {
    Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "checks: $checks   failures: $failures"
if ($failures -ne 0) { exit 1 }
