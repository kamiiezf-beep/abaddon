# Exercises themes/apply.ps1 against a sandbox, so the install path is proven
# before anyone points it at a real Abaddon folder.
#
#   pwsh themes/tests/apply.test.ps1
#
# The script under test is deliberately cautious - it refuses a folder with no
# css, it backs up the stock sheet exactly once, it reverts byte for byte, and
# it honours -WhatIf. None of that is exercised by theme.test.mjs, which only
# reads the generated sheets.
#
# Everything happens in a temp sandbox that is removed on exit.

[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$themeDir = Split-Path -Parent $here
$repoRoot = Split-Path -Parent $themeDir
$apply = Join-Path $themeDir "apply.ps1"
$stockSource = Join-Path $repoRoot "res\css\main.css"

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

function Read-Text([string]$path) {
    return [System.IO.File]::ReadAllText($path)
}

function New-Sandbox {
    $root = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-apply-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    $app = Join-Path $root "app"
    New-Item -ItemType Directory -Force -Path (Join-Path $app "css") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $app "res\css") | Out-Null
    Copy-Item -LiteralPath $stockSource -Destination (Join-Path $app "res\css\main.css") -Force
    return @{ Root = $root; App = $app }
}

if (-not (Test-Path -LiteralPath $apply)) {
    Write-Host "  FAIL themes/apply.ps1 is missing" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path -LiteralPath $stockSource)) {
    Write-Host "  FAIL res/css/main.css is missing" -ForegroundColor Red
    exit 1
}

$themes = Get-ChildItem -LiteralPath $themeDir -Filter *.css | ForEach-Object { $_.BaseName } | Sort-Object
$stockText = (Read-Text $stockSource).TrimEnd()
$stockBytes = [System.IO.File]::ReadAllBytes($stockSource)

$sandbox = New-Sandbox
$app = $sandbox.App
$target = Join-Path $app "css\main.css"
$backup = Join-Path $app "css\main.stock.css"

try {
    Write-Host ""
    Write-Host "== each theme installs, stock first then theme"

    foreach ($theme in $themes) {
        & $apply -Theme $theme -InstallDir $app *> $null

        Ok "$theme`: file written" (Test-Path -LiteralPath $target)

        $bytes = [System.IO.File]::ReadAllBytes($target)
        Ok "$theme`: no UTF-8 BOM" (-not ($bytes[0] -eq 0xef -and $bytes[1] -eq 0xbb -and $bytes[2] -eq 0xbf))

        $out = Read-Text $target
        $themeText = (Read-Text (Join-Path $themeDir "$theme.css")).TrimEnd()
        $baseText = (Read-Text (Join-Path $themeDir "base\base.css")).TrimEnd()

        Ok "$theme`: stock is present verbatim" ($out.Contains($stockText))
        Ok "$theme`: base layer is present verbatim" ($out.Contains($baseText))
        Ok "$theme`: theme is present verbatim" ($out.Contains($themeText))

        $stockAt = $out.IndexOf($stockText)
        $baseAt = $out.IndexOf($baseText)
        $themeAt = $out.IndexOf($themeText)
        Ok "$theme`: stock comes first" ($stockAt -ge 0 -and $themeAt -gt $stockAt) "stock at $stockAt, theme at $themeAt"
        Ok "$theme`: stock, then base, then palette" ($stockAt -ge 0 -and $baseAt -gt $stockAt -and $themeAt -gt $baseAt) "stock $stockAt, base $baseAt, theme $themeAt"

        Ok "$theme`: theme appended, not prepended" ($out.TrimEnd().EndsWith($themeText))

        $open = ($out.ToCharArray() | Where-Object { $_ -eq '{' }).Count
        $close = ($out.ToCharArray() | Where-Object { $_ -eq '}' }).Count
        Ok "$theme`: braces balance" ($open -eq $close) "$open open, $close close"
    }

    Write-Host ""
    Write-Host "== the backup is taken once and kept"

    Ok "backup exists" (Test-Path -LiteralPath $backup)
    $backupBytes = [System.IO.File]::ReadAllBytes($backup)
    Ok "backup is the untouched stock sheet" (
        [System.Convert]::ToBase64String($backupBytes) -eq [System.Convert]::ToBase64String($stockBytes)
    )

    # A second install must not overwrite the backup with the already-themed
    # file, or revert would restore a theme.
    & $apply -Theme $themes[0] -InstallDir $app *> $null
    $backupBytes2 = [System.IO.File]::ReadAllBytes($backup)
    Ok "re-installing does not overwrite the backup" (
        [System.Convert]::ToBase64String($backupBytes2) -eq [System.Convert]::ToBase64String($stockBytes)
    )

    Write-Host ""
    Write-Host "== re-installing does not double the sheet"

    # Once a theme is installed, css\main.css is stock + base + theme. Resolving
    # the stock sheet from it again appends the theme to a sheet that already has
    # it, so every re-run made the file bigger. The backup is the stock source.
    #
    # Byte equality, not length equality: an earlier marker line embedded the
    # resolved stock path, so a second install was two bytes longer while writing
    # identical CSS - a length check called that a pass.
    $onceBytes = [System.IO.File]::ReadAllBytes($target)
    & $apply -Theme $themes[0] -InstallDir $app *> $null
    $twiceBytes = [System.IO.File]::ReadAllBytes($target)
    Ok "a third install produces the same sheet" (
        [System.Convert]::ToBase64String($onceBytes) -eq [System.Convert]::ToBase64String($twiceBytes)
    ) "$($onceBytes.Length) bytes, then $($twiceBytes.Length) bytes"

    Write-Host ""
    Write-Host "== the first install reads the stock sheet, later ones read the backup"

    # The transition that broke was install 1 (stock from res\css) to install 2
    # (stock from the backup install 1 had just written). Comparing two installs
    # that both read the backup - which is what the check below used to do after
    # eight theme installs - takes the same path twice and cannot see it.
    #
    # Byte equality alone still cannot say which source was read: with the backup
    # deleted, a resolver that preferred the already-themed target would double
    # the sheet both times and compare equal to itself. So the stock sheet in the
    # sandbox carries a marker only it can contribute, and the install's own
    # printed source line is captured as well.
    $resSheet = Join-Path $app "res\css\main.css"
    $resBytes = [System.IO.File]::ReadAllBytes($resSheet)
    $marker = "/* stock-source marker: this line exists only in res\css */"
    $marked = (Read-Text $resSheet).TrimEnd() + "`r`n" + $marker + "`r`n"
    [System.IO.File]::WriteAllText($resSheet, $marked, (New-Object System.Text.UTF8Encoding($false)))

    Remove-Item -LiteralPath $backup -Force
    $installOne = (& $apply -Theme $themes[0] -InstallDir $app *>&1) -join "`n"
    $fromStock = [System.IO.File]::ReadAllBytes($target)
    Ok "the first install writes a backup of the stock sheet" (Test-Path -LiteralPath $backup)
    Ok "the first install carries a line only res\css could give it" ((Read-Text $target).Contains($marker))
    $sourceLine = ($installOne -split "`n" | Where-Object { $_ -match "stock from" }) -join " "
    Ok "the first install names res\css as its stock source" ($sourceLine -match "res[\\/]css") $sourceLine.Trim()

    $installTwo = (& $apply -Theme $themes[0] -InstallDir $app *>&1) -join "`n"
    $fromBackup = [System.IO.File]::ReadAllBytes($target)
    Ok "install 1 from res\css and install 2 from the backup are byte-identical" (
        [System.Convert]::ToBase64String($fromStock) -eq [System.Convert]::ToBase64String($fromBackup)
    ) "$($fromStock.Length) bytes, then $($fromBackup.Length) bytes"
    $secondLine = ($installTwo -split "`n" | Where-Object { $_ -match "stock from" }) -join " "
    Ok "the second install names the backup as its stock source" ($secondLine -match "main\.stock\.css") $secondLine.Trim()

    # Put the sandbox back the way the later checks expect it: the stock sheet
    # without the marker, and a backup taken from that sheet.
    [System.IO.File]::WriteAllBytes($resSheet, $resBytes)
    Remove-Item -LiteralPath $backup -Force
    & $apply -Theme $themes[0] -InstallDir $app *> $null

    Write-Host ""
    Write-Host "== revert restores the exact bytes"

    & $apply -Revert -InstallDir $app *> $null
    $reverted = [System.IO.File]::ReadAllBytes($target)
    Ok "revert is byte-identical to the original stock sheet" (
        [System.Convert]::ToBase64String($reverted) -eq [System.Convert]::ToBase64String($stockBytes)
    )

    Write-Host ""
    Write-Host "== -WhatIf writes nothing"

    $before = [System.IO.File]::ReadAllBytes($target)
    & $apply -Theme $themes[0] -InstallDir $app -WhatIf *> $null
    $after = [System.IO.File]::ReadAllBytes($target)
    Ok "-WhatIf left the file untouched" (
        [System.Convert]::ToBase64String($before) -eq [System.Convert]::ToBase64String($after)
    )

    Write-Host ""
    Write-Host "== refusals"

    $threw = $false
    try { & $apply -Theme "not-a-theme" -InstallDir $app *> $null } catch { $threw = $true }
    Ok "an unknown theme is refused" $threw

    $threw = $false
    $empty = Join-Path $sandbox.Root "empty"
    New-Item -ItemType Directory -Force -Path $empty | Out-Null
    try { & $apply -Theme $themes[0] -InstallDir $empty *> $null } catch { $threw = $true }
    Ok "a folder with no css is refused" $threw

    $threw = $false
    $fresh = New-Sandbox
    try { & $apply -Revert -InstallDir $fresh.App *> $null } catch { $threw = $true }
    Ok "revert with no backup is refused" $threw
    Remove-Item -Recurse -Force $fresh.Root -ErrorAction SilentlyContinue

    $threw = $false
    try { & $apply -InstallDir $app *> $null } catch { $threw = $true }
    Ok "no -Theme and no -Revert is refused" $threw

    Write-Host ""
    Write-Host "== a stock sheet in the root is still found"

    $alt = Join-Path $sandbox.Root "alt"
    New-Item -ItemType Directory -Force -Path (Join-Path $alt "css") | Out-Null
    Copy-Item -LiteralPath $stockSource -Destination (Join-Path $alt "main.css") -Force
    $threw = $false
    try { & $apply -Theme $themes[0] -InstallDir $alt *> $null } catch { $threw = $true }
    Ok "installs when the stock sheet sits in the root" (-not $threw)
    Ok "and the result is still stock + theme" (
        (Test-Path -LiteralPath (Join-Path $alt "css\main.css")) -and
        (Read-Text (Join-Path $alt "css\main.css")).Contains($stockText)
    )
}
finally {
    Remove-Item -Recurse -Force $sandbox.Root -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "checks: $checks   failures: $($failures.Count)"
if ($failures.Count) {
    foreach ($f in $failures) { Write-Host "  - $f" -ForegroundColor Red }
    exit 1
}
exit 0
