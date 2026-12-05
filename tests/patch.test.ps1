#!/usr/bin/env pwsh
# Proves every patch in patches/ still applies to the upstream commit it was
# written against.
#
#   pwsh tests/patch.test.ps1
#
# Why this exists: a .patch file in a repository is a claim. The claim is "you
# can take an unmodified Abaddon, run `git apply` on this, and get the feature."
# Nothing else in the tree checks that. The patch was generated from a commit
# that has since had README sections rewritten under it, so the only honest way
# to test it is to check it out and try.
#
# The base is pinned, not discovered. Upstream moves; a patch that no longer
# applies to the *tip* is not a defect, but one that no longer applies to the
# commit it was verified against is. When this fails, either the patch is stale
# or the base below needs updating - both are things to look at, which is the
# point.

[CmdletBinding()]
param(
    # Leave the worktree behind so the applied result can be inspected.
    [switch]$Keep
)

# git writes progress and warnings to stderr, and with ErrorActionPreference
# set to Stop that becomes a terminating error in the middle of a normal
# command. The exit code is the signal here, not the stream.
$ErrorActionPreference = "Continue"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here "..")).Path
$patches = Join-Path $root "patches"

# The upstream commit the patches were written and verified against:
# "fix READY being discarded when application_id is null (#427)".
$Base = "7b3a4ff"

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
Write-Host "== the repository"

if (-not (Test-Path (Join-Path $root ".git"))) {
    Write-Host "not a git repository, nothing to check against"
    exit 0
}

Push-Location $root
try {
    & git cat-file -e "$Base^{commit}" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Fail "the pinned base commit $Base is not in this repository. Clone with full history, or update `$Base."
    }
    Ok "the base commit $Base is present" $true

    $files = @(Get-ChildItem -Path $patches -Filter *.patch -ErrorAction SilentlyContinue | Sort-Object Name)
    Ok "there is at least one patch" ($files.Count -gt 0) "nothing in patches/"

    if ($files.Count -eq 0) { exit 1 }

    # One worktree, re-pointed at the base for each patch, so a failure in one
    # cannot leave the next one applying to a half-patched tree.
    $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("abaddon-patch-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    & git worktree add --detach $tmp $Base 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "could not create a worktree at $Base" }

    try {
        foreach ($file in $files) {
            Write-Host ""
            Write-Host "== $($file.Name)"

            Push-Location $tmp
            try {
                & git checkout --detach $Base 2>&1 | Out-Null
                & git clean -fdxq 2>$null

                $check = & git apply --check $file.FullName 2>&1
                Ok "$($file.Name): applies to $Base" ($LASTEXITCODE -eq 0) ($check -join "`n")

                if ($LASTEXITCODE -eq 0) {
                    # --check only proves the hunks line up. Apply it for real
                    # and confirm the files it claims to touch actually changed.
                    & git apply $file.FullName 2>&1 | Out-Null
                    Ok "$($file.Name): applies for real" ($LASTEXITCODE -eq 0) ""

                    # status, not diff: a patch that adds a new file leaves it
                    # untracked, and diff says nothing about those. -uall stops
                    # git collapsing a new directory into one "tests/" entry.
                    $dirty = @(& git status --porcelain -uall 2>$null | ForEach-Object {
                        if ($_.Length -gt 3) { $_.Substring(3).Trim('"') } else { "" }
                    } | Where-Object { $_ })
                    Ok "$($file.Name): changed something" ($dirty.Count -gt 0) "the patch applied and touched nothing"

                    $declared = @(& git apply --numstat $file.FullName 2>$null | ForEach-Object { ($_ -split "`t")[2] })
                    $missing = @($declared | Where-Object { $_ -and ($dirty -notcontains $_) })
                    Ok "$($file.Name): every file it names was modified" ($missing.Count -eq 0) ("untouched: " + ($missing -join ", "))

                    # Applying to upstream proves the hunks still line up. It
                    # does not prove the patch is still the change this tree
                    # ships - the source moves on after a patch is cut, and then
                    # the patch describes something that no longer exists.
                    #
                    # Byte equality would be wrong for a different reason: this
                    # tree keeps adding settings next to ghost mode, so a patch
                    # cut before those will never reproduce the file exactly.
                    # The claim that matters is narrower and checkable - every
                    # line the patch adds to src/ is a line this tree contains.
                    $added = @{}
                    $current = $null
                    foreach ($line in Get-Content -LiteralPath $file.FullName) {
                        if ($line -match '^\+\+\+ b/(.+)$') { $current = $Matches[1]; continue }
                        if ($line -match '^--- ') { continue }
                        if ($null -eq $current) { continue }
                        if ($line.StartsWith("+")) {
                            $body = $line.Substring(1)
                            if ($body.Trim().Length -eq 0) { continue }
                            if (-not $added.ContainsKey($current)) {
                                $added[$current] = New-Object System.Collections.Generic.List[string]
                            }
                            $added[$current].Add($body)
                        }
                    }

                    $absent = @()
                    foreach ($rel in $added.Keys) {
                        if (-not $rel.StartsWith("src/")) { continue }
                        $shipped = Join-Path $root $rel
                        if (-not (Test-Path $shipped)) { $absent += "$rel (missing in this tree)"; continue }
                        $text = Get-Content -LiteralPath $shipped
                        foreach ($want in $added[$rel]) {
                            if ($text -notcontains $want) { $absent += "$rel : $($want.Trim())" }
                        }
                    }
                    Ok "$($file.Name): every source line it adds is in this tree" ($absent.Count -eq 0) (($absent | Select-Object -First 6) -join "`n")
                }
            } finally {
                Pop-Location
            }
        }
    } finally {
        if (-not $Keep) {
            & git worktree remove --force $tmp 2>&1 | Out-Null
            if ($LASTEXITCODE -ne 0) { Write-Host "  note  could not remove the worktree at $tmp" -ForegroundColor Yellow }
        } else {
            Write-Host ""
            Write-Host "worktree kept at $tmp"
        }
    }
} finally {
    Pop-Location
}

Write-Host ""
Write-Host "checks: $checks   failures: $failures"
if ($failures -ne 0) { exit 1 }
