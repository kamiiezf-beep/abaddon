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
set -uo pipefail

status=0

while IFS= read -r line || [ -n "$line" ]; do
    # A CRLF fixture is not worth a false "unknown".
    line="${line%$'\r'}"
    # ldd lines that carry a decision are "  soname => path (0x...)".
    case "$line" in
        *"=>"*) ;;
        *) continue ;;
    esac

    soname="$(printf '%s\n' "$line" | awk '{ print $1 }')"
    rest="$(printf '%s\n' "$line" | sed 's/^[^=]*=>[[:space:]]*//')"
    path="$(printf '%s\n' "$rest" | awk '{ print $1 }')"

    [ -n "$soname" ] || continue

    case "$rest" in
        "not found"*)
            printf 'missing\t%s\n' "$soname"
            status=1
            continue
            ;;
    esac

    case "$path" in
        /mingw64/*|/clang64/*|/ucrt64/*)
            printf 'copy\t%s\n' "$path"
            ;;
        /usr/*|/bin/*|/lib/*)
            # msys-2.0.dll lives here. A mingw build that links it is not
            # standalone, and copying it drags in the whole msys runtime.
            printf 'runtime\t%s\n' "$path"
            status=1
            ;;
        [A-Za-z]:[\\/]*|/c/*|/cygdrive/*|/windows/*|/Windows/*)
            printf 'system\t%s\n' "$path"
            ;;
        "")
            printf 'missing\t%s\n' "$soname"
            status=1
            ;;
        *)
            printf 'unknown\t%s\n' "$path"
            status=1
            ;;
    esac
done

exit "$status"
