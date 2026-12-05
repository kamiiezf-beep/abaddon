#!/usr/bin/env bash
# Installs everything the Windows build needs, inside MSYS2.
#
#   C:\msys64\msys2_shell.cmd -mingw64
#   bash ci/msys-install-deps.sh
#
# This is the only step that needs the network and the only step that touches
# anything outside this repository. Nothing here needs Administrator: MSYS2
# lives in a user-writable folder and pacman writes inside it.
set -euo pipefail

case "$(uname -s)" in
    MINGW64_NT*) ;;
    *)
        echo "run this inside the MSYS2 MINGW64 shell, not $(uname -s)" >&2
        echo '  C:\msys64\msys2_shell.cmd -mingw64' >&2
        exit 1
        ;;
esac

pacman -S --needed --noconfirm \
    mingw-w64-x86_64-toolchain \
    mingw-w64-x86_64-cmake \
    mingw-w64-x86_64-ninja \
    mingw-w64-x86_64-pkgconf \
    mingw-w64-x86_64-gtkmm3 \
    mingw-w64-x86_64-libhandy \
    mingw-w64-x86_64-libsodium \
    mingw-w64-x86_64-opus \
    mingw-w64-x86_64-curl \
    mingw-w64-x86_64-openssl \
    mingw-w64-x86_64-zlib \
    mingw-w64-x86_64-sqlite3 \
    mingw-w64-x86_64-nlohmann-json \
    mingw-w64-x86_64-spdlog \
    mingw-w64-x86_64-rust \
    mingw-w64-x86_64-ca-certificates \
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

echo
echo "done. next: bash ci/build-standalone.sh"
