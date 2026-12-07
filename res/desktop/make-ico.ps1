# Renders res/desktop/icon.svg into res/desktop/icon.ico, the multi-size icon the
# exe carries through res/desktop/abaddon.rc.
#
#   powershell -NoProfile -File res/desktop/make-ico.ps1
#
# Every size is baked in rather than left to the shell: Windows asks for 16 in
# the tree view, 32 on a 100% taskbar, 48 on a 150% one, 96 for Explorer's large
# icons, and 256 for Alt-Tab and the jumbo view. A single-size icon gets rescaled
# for the rest and the cat goes soft.
#
# rsvg-convert ships with MSYS2 (mingw-w64-ucrt-x86_64-librsvg). Pass -Tool if it
# is not on PATH; the usual location is C:\msys64\ucrt64\bin\rsvg-convert.exe.

[CmdletBinding()]
param(
    [string]$Tool = "rsvg-convert",
    # A string rather than [int[]]: a PowerShell array default in a -File script
    # is bound as one string and the conversion throws before the script starts.
    [string]$Sizes = "16,24,32,48,64,96,128,256"
)

$ErrorActionPreference = "Stop"

$here = $PSScriptRoot
$svg = Join-Path $here "icon.svg"
$ico = Join-Path $here "icon.ico"
# 64 is also written out on its own: the tray icon loads a PNG at runtime, and a
# 256px source downscaled to a 16px tray cell is mush.
$traySize = 64
$wanted = @($Sizes -split "," | ForEach-Object { [int]$_.Trim() } | Where-Object { $_ -gt 0 -and $_ -le 256 })
if ($wanted -notcontains $traySize) { $wanted += $traySize; $wanted = $wanted | Sort-Object }

if (-not (Test-Path -LiteralPath $svg)) { throw "no source art at $svg" }

$resolved = (Get-Command $Tool -ErrorAction SilentlyContinue).Source
if (-not $resolved) {
    # The usual install, then the per-user one, then whatever MSYS2_ROOT says.
    $candidates = @(
        "C:\msys64\ucrt64\bin\rsvg-convert.exe",
        (Join-Path $env:USERPROFILE "msys64\ucrt64\bin\rsvg-convert.exe"),
        $(if ($env:MSYS2_ROOT) { Join-Path $env:MSYS2_ROOT "ucrt64\bin\rsvg-convert.exe" })
    ) | Where-Object { $_ }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) { $resolved = $candidate; break }
    }
}
if (-not $resolved) { throw "rsvg-convert not found; pass -Tool <path>" }

$work = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-ico-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $work | Out-Null

try {
    $frames = @()
    foreach ($size in $wanted) {
        $png = Join-Path $work "icon-$size.png"
        & $resolved -w $size -h $size -o $png $svg
        if ($LASTEXITCODE -ne 0) { throw "rsvg-convert failed at ${size}px" }
        if ($size -eq $traySize) { Copy-Item -LiteralPath $png -Destination (Join-Path $here "icon-$traySize.png") -Force }
        $frames += [pscustomobject]@{ Size = $size; Data = [System.IO.File]::ReadAllBytes($png) }
    }

    # ICONDIR + one ICONDIRENTRY per frame, then the payloads. Each frame is a PNG
    # rather than a BMP: Vista and later read PNG-in-ICO natively, and it keeps the
    # 256px frame from being a 256 KB uncompressed blob.
    $stream = New-Object System.IO.MemoryStream
    $writer = New-Object System.IO.BinaryWriter($stream)

    $writer.Write([uint16]0)                  # reserved
    $writer.Write([uint16]1)                  # 1 = icon
    $writer.Write([uint16]$frames.Count)

    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        # 0 means 256 in an ICONDIRENTRY; the field is a byte.
        $dimension = if ($frame.Size -ge 256) { 0 } else { $frame.Size }
        $writer.Write([byte]$dimension)       # width
        $writer.Write([byte]$dimension)       # height
        $writer.Write([byte]0)                # palette entries
        $writer.Write([byte]0)                # reserved
        $writer.Write([uint16]1)              # colour planes
        $writer.Write([uint16]32)             # bits per pixel
        $writer.Write([uint32]$frame.Data.Length)
        $writer.Write([uint32]$offset)
        $offset += $frame.Data.Length
    }

    foreach ($frame in $frames) { $writer.Write($frame.Data) }
    $writer.Flush()

    [System.IO.File]::WriteAllBytes($ico, $stream.ToArray())
    $writer.Dispose()
    $stream.Dispose()

    $sizes = ($Sizes -join ", ")
    Write-Host ("wrote {0} - {1} frames ({2}px), {3:N0} bytes" -f $ico, $frames.Count, $sizes, (Get-Item -LiteralPath $ico).Length)
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
