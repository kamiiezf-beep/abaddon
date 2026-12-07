#!/usr/bin/env bash
# Classifies one binary's `ldd` output so the bundler can decide what to copy.
#
#   ldd build-standalone/abaddon.exe | bash ci/classify-ldd.sh
#
# Prints one decision per line, tab-separated:
#
#   copy<TAB>/mingw64/bin/libgtk-3-0.dll    comes from the toolchain, copy it
#   system<TAB>C:\WINDOWS\system32\KERNEL32.dll   ships with Windows, skip
#   missing<TAB>libfoo.dll                  ldd could not resolve it
#   runtime<TAB>/usr/bin/msys-2.0.dll       MSYS runtime, not a mingw dependency
#   unknown<TAB>/opt/foo/libfoo.so          resolved somewhere unexpected
#
# Exit 0 when every line is `copy` or `system`. Exit 1 otherwise, after printing
# every decision, so the caller can show the whole picture instead of the first
# problem.
#
# Why this is a separate script: the previous version of the bundler selected
# with `awk '/=> \/mingw64/ { print $3 }'` and silently ignored everything else.
# A resolved-but-ignored dependency is the worst case - the build succeeds, the
# bundle looks complete, and the app dies on a stranger's machine with a dialog
# box naming a DLL. This turns that into a line of text during the build.
#
# Why it is one awk and not a read loop: the first version split each line with
# `awk` and `sed` inside command substitution, which is three forks per
# dependency. A fork on Windows costs tens of milliseconds, ldd on a GTK dll
# prints a hundred lines, and the closure walks seventy dlls - the bundler spent
# most of a build in fork. Same decisions, same exit status, one process.
set -uo pipefail

awk '
    # ldd on Windows ends its lines with CRLF. A stray CR is not worth a false
    # "unknown", so it goes before anything looks at the field.
    { sub(/\r$/, "") }

    # Only lines of the form "  soname => path (0x...)" carry a decision.
    !/=>/ { next }

    {
        soname = $1
        if (soname == "") next

        # Everything after the first "=>", then the first field of that.
        rest = $0
        sub(/^[^=]*=>[[:space:]]*/, "", rest)
        path = rest
        sub(/[[:space:]].*$/, "", path)

        if (rest ~ /^not found/) { printf "missing\t%s\n", soname; bad = 1; next }

        if (path ~ /^\/(mingw64|clang64|ucrt64)\//) { printf "copy\t%s\n", path; next }

        # msys-2.0.dll lives here. A mingw build that links it is not
        # standalone, and copying it drags in the whole msys runtime.
        if (path ~ /^\/(usr|bin|lib)\//) { printf "runtime\t%s\n", path; bad = 1; next }

        if (path ~ /^[A-Za-z]:[\\\/]/ || path ~ /^\/c\// || path ~ /^\/cygdrive\// || path ~ /^\/[Ww]indows\//) {
            printf "system\t%s\n", path
            next
        }

        if (path == "") { printf "missing\t%s\n", soname; bad = 1; next }

        printf "unknown\t%s\n", path
        bad = 1
    }

    END { exit bad ? 1 : 0 }
'
