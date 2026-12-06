#!/usr/bin/env bash
# One command: clean build, then a folder that runs on a machine with no MSYS2.
#
#   C:\msys64\msys2_shell.cmd -mingw64
#   cd /c/Users/<you>/Desktop/ollie-tools/abaddon
#   bash ci/build-standalone.sh
#
# Options:
#   THEME=onyx|abyss|slate|nord|mocha|gruvbox    (default onyx)
#   JOBS=<n>                                      (default: every core)
#   CLEAN=1                                       wipes build-standalone first
#
# Run ci/msys-install-deps.sh first, once.
set -euo pipefail

# uname reports MINGW64_NT for every environment in this MSYS2 build, so it
# cannot distinguish UCRT64 from MSYS. MSYSTEM can, and the compiler path proves
# PATH agrees with it.
if [ "${MSYSTEM:-}" != "UCRT64" ]; then
    echo "run this inside the MSYS2 UCRT64 shell, not ${MSYSTEM:-an unset MSYSTEM} (uname says $(uname -s))" >&2
    echo '  C:\msys64\msys2_shell.cmd -ucrt64' >&2
    exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/build-standalone"
DIST="$ROOT/dist/Abaddon"
THEME="${THEME:-onyx}"
JOBS="${JOBS:-$(nproc)}"

cd "$ROOT"

echo "== toolchain"
for tool in git cmake ninja pkg-config gcc rustc; do
    command -v "$tool" >/dev/null 2>&1 || {
        echo "missing $tool. run: bash ci/msys-install-deps.sh" >&2
        exit 1
    }
done

echo "== submodules"
# Empty submodule folders are the single most common cause of a configure that
# fails three layers deep with a missing target.
git submodule update --init --recursive

echo "== configure"
if [ "${CLEAN:-0}" = "1" ]; then
    rm -rf "$BUILD"
fi

# CMAKE_POLICY_VERSION_MINIMUM exists for exactly one reason here:
# subprojects/ixwebsocket declares cmake_minimum_required(VERSION 3.4.1), and
# CMake 4.0 removed compatibility with anything below 3.5 - it is a hard
# configure error, not a warning. MSYS2 ships cmake 4.5.1 and has no
# ixwebsocket package, so find_package(IXWebSocket QUIET) fails and the build
# always takes the submodule path. Without this flag the first configure dies
# with "Compatibility with CMake < 3.5 has been removed from CMake".
#
# 3.5 is the floor CMake 4 accepts. It does not change how anything compiles,
# only which policy defaults an old CMakeLists is read against. The other
# submodules are already fine: keychain 3.12.4, mlspp 3.13, libdave/cpp 3.20,
# top level 3.16. Drop the flag once ixwebsocket bumps its minimum.
cmake -S "$ROOT" -B "$BUILD" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
    -DCMAKE_C_FLAGS_RELEASE="-O2 -DNDEBUG" \
    -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG"

echo "== build ($JOBS jobs)"
cmake --build "$BUILD" --parallel "$JOBS"

echo "== bundle"
bash "$ROOT/ci/make-msys2-release.sh" "$BUILD/abaddon.exe" "$DIST" "$THEME"

echo
echo "next: copy dist/Abaddon somewhere clean and double-click run.bat"
