#!/usr/bin/env bash
# Installs everything the Windows build needs, inside MSYS2.
#
#   C:\msys64\msys2_shell.cmd -ucrt64
#   bash ci/msys-install-deps.sh
#
# This is the only step that needs the network and the only step that touches
# anything outside this repository. Nothing here needs Administrator: MSYS2
# lives in a user-writable folder and pacman writes inside it.
#
# ---------------------------------------------------------------------------
# Why UCRT64 and not MINGW64
#
# This used to target the `mingw64` environment, because that was the default
# for years. It no longer is. As of late 2026 the mingw64 repository is being
# wound down: it carries 837 packages against ucrt64's 3978, and the ones that
# matter are gone. Concretely, on a freshly installed MSYS2:
#
#   pacman -Sl mingw64 | grep gtkmm3      -> nothing
#   pacman -Sl ucrt64  | grep gtkmm3      -> 3.24.11-1
#
# `gtkmm3`, `libhandy`, `libsodium`, `nlohmann-json` and `sqlite3` all 404 in
# mingw64. The old pkg.tar.zst files are still sitting in the file index, which
# is why a search of repo.msys2.org suggests they exist - but they are not in
# the package database, so pacman refuses them with "target not found".
#
# UCRT64 is the supported successor: same gcc toolchain, same GTK, but linked
# against UCRT instead of MSVCRT. Two naming differences: every package is
# `mingw-w64-ucrt-x86_64-*`, and SQLite is `...-sqlite`, not `...-sqlite3`.
# ---------------------------------------------------------------------------
set -euo pipefail

# uname is not usable as the guard here: this MSYS2 build reports
# MINGW64_NT-10.0 for every environment, including UCRT64 and MSYS. MSYSTEM is
# the value that actually changes, so that is what is checked - and then the
# compiler path is checked too, because MSYSTEM can be set by hand while PATH
# still points somewhere else.
if [ "${MSYSTEM:-}" != "UCRT64" ]; then
    echo "run this inside the MSYS2 UCRT64 shell, not ${MSYSTEM:-an unset MSYSTEM} (uname says $(uname -s))" >&2
    echo '  C:\msys64\msys2_shell.cmd -ucrt64' >&2
    echo >&2
    echo "the mingw64 environment no longer carries gtkmm3, libhandy, libsodium," >&2
    echo "nlohmann-json or sqlite3 - see the comment at the top of this file." >&2
    exit 1
fi

pacman -S --needed --noconfirm \
    mingw-w64-ucrt-x86_64-toolchain \
    mingw-w64-ucrt-x86_64-cmake \
    mingw-w64-ucrt-x86_64-ninja \
    mingw-w64-ucrt-x86_64-pkgconf \
    mingw-w64-ucrt-x86_64-gtkmm3 \
    mingw-w64-ucrt-x86_64-libhandy \
    mingw-w64-ucrt-x86_64-libsodium \
    mingw-w64-ucrt-x86_64-opus \
    mingw-w64-ucrt-x86_64-curl \
    mingw-w64-ucrt-x86_64-openssl \
    mingw-w64-ucrt-x86_64-zlib \
    mingw-w64-ucrt-x86_64-sqlite \
    mingw-w64-ucrt-x86_64-nlohmann-json \
    mingw-w64-ucrt-x86_64-spdlog \
    mingw-w64-ucrt-x86_64-rust \
    mingw-w64-ucrt-x86_64-ca-certificates \
    git \
    unzip

# openssl and zlib are already pulled in by curl and gtk, but they are named
# here because CMakeLists.txt asks for both with find_package(... REQUIRED). A
# REQUIRED dependency that only exists as somebody else's transitive dependency
# is one package bump away from a configure error nobody expects.

# rust is not optional: mlspp builds its HPKE half with cargo, and libdave needs
# mlspp. A missing cargo shows up as a configure error, not a link error.
echo
echo "checking the toolchain"
for tool in gcc g++ cmake ninja pkg-config rustc cargo; do
    if command -v "$tool" >/dev/null 2>&1; then
        printf '  %-12s %s\n' "$tool" "$(command -v "$tool")"
    else
        printf '  %-12s MISSING\n' "$tool"
        exit 1
    fi
done

# The UCRT64 prefix has to be the one on PATH, or a stale mingw64 shell will
# find a gcc that produces MSVCRT binaries and nothing will link.
case "$(command -v gcc)" in
    /ucrt64/bin/gcc) printf '  %-12s %s\n' "prefix" "/ucrt64 - correct" ;;
    *)
        echo "gcc resolves to $(command -v gcc), which is not /ucrt64/bin/gcc" >&2
        echo "you are probably in the wrong MSYS2 environment" >&2
        exit 1
        ;;
esac

echo
echo "done. next: bash ci/build-standalone.sh"
