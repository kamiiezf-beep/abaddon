# Installs one of the Abaddon themes in this folder.
#
#   .\apply.ps1 -Theme slate -InstallDir "C:\Program Files\Abaddon"
#   .\apply.ps1 -Theme abyss -InstallDir "." -WhatIf
#   .\apply.ps1 -Revert -InstallDir "C:\Program Files\Abaddon"
#
# Abaddon loads css\<gui.css setting> relative to the program folder, and the
# default setting is main.css. A theme here is only overrides, so the stock
# sheet is copied in first and the theme appended after it. That keeps every
# layout rule in place and changes nothing but colour.

[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$Theme,
    [string]$InstallDir = ".",
    [switch]$Revert
)

$ErrorActionPreference = "Stop"

function Resolve-InstallDir([string]$path) {
    $full = (Resolve-Path -LiteralPath $path -ErrorAction Stop).Path

    if (-not (Test-Path -LiteralPath (Join-Path $full "css"))) {
        throw "no css folder in $full - point -InstallDir at the folder holding the Abaddon program"
    }

    return $full
}

function Find-StockSheet([string]$dir) {
    # The backup comes first: once a theme has been installed, css\main.css is
    # stock + theme, and using it as the stock sheet again doubles the whole
    # sheet on every re-run. The backup is by definition the untouched copy.
    #
    # Packaged builds ship res\css\main.css; some unpackaged ones put it in css\.
    $candidates = @(
        (Join-Path $dir "css\main.stock.css"),
        (Join-Path $dir "res\css\main.css"),
        (Join-Path $dir "css\main.css"),
        (Join-Path $dir "main.css")
    )

    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }

    throw "could not find the stock main.css - looked in res\css, css and the root of $dir"
}

function Assert-Balanced([string]$text, [string]$label) {
    $depth = 0
    $line = 1

    foreach ($character in $text.ToCharArray()) {
        if ($character -eq "`n") { $line++ }
        elseif ($character -eq '{') { $depth++ }
        elseif ($character -eq '}') {
            $depth--
            if ($depth -lt 0) { throw "$label has a closing brace with no opener at line $line" }
        }
    }

    if ($depth -ne 0) { throw "$label has $depth unclosed block(s)" }
}

$dir = Resolve-InstallDir $InstallDir
$target = Join-Path $dir "css\main.css"
$backup = Join-Path $dir "css\main.stock.css"

if ($Revert) {
    if (-not (Test-Path -LiteralPath $backup)) { throw "no backup at $backup - nothing to revert to" }

    if ($PSCmdlet.ShouldProcess($target, "restore stock stylesheet")) {
        Copy-Item -LiteralPath $backup -Destination $target -Force
        Write-Host "restored $target from $backup"
    }

    return
}

if (-not $Theme) { throw "pass -Theme <name> (slate, abyss) or -Revert" }

$themeFile = Join-Path $PSScriptRoot "$Theme.css"

if (-not (Test-Path -LiteralPath $themeFile)) {
    $available = (Get-ChildItem -LiteralPath $PSScriptRoot -Filter *.css | ForEach-Object { $_.BaseName }) -join ", "
    throw "no theme '$Theme' here. available: $available"
}

$stockPath = Find-StockSheet $dir
$stock = Get-Content -LiteralPath $stockPath -Raw
$themeText = Get-Content -LiteralPath $themeFile -Raw

Assert-Balanced $stock $stockPath
Assert-Balanced $themeText $themeFile

$combined = @(
    "/* stock stylesheet: $stockPath */",
    $stock.TrimEnd(),
    "",
    "/* theme: $Theme */",
    $themeText.TrimEnd(),
    ""
) -join "`r`n"

if ($PSCmdlet.ShouldProcess($target, "install the $Theme theme")) {
    if (-not (Test-Path -LiteralPath $backup)) {
        Copy-Item -LiteralPath $stockPath -Destination $backup -Force
        Write-Host "backed up the stock sheet to $backup"
    }

    [System.IO.File]::WriteAllText($target, $combined, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "installed '$Theme' -> $target"
    Write-Host ("{0:N0} bytes ({1:N0} stock + {2:N0} theme)" -f $combined.Length, $stock.Length, $themeText.Length)
    Write-Host ""
    Write-Host "Abaddon watches that file, so it should reload on its own."
    Write-Host "If it does not: View -> Reload CSS, or restart Abaddon."
}
