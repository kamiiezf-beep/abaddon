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

case "$(uname -s)" in
    MINGW64_NT*) ;;
    *)
        echo "run this inside the MSYS2 MINGW64 shell, not $(uname -s)" >&2
        echo '  C:\msys64\msys2_shell.cmd -mingw64' >&2
        exit 1
        ;;
esac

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

cmake -S "$ROOT" -B "$BUILD" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_C_FLAGS_RELEASE="-O2 -DNDEBUG" \
    -DCMAKE_CXX_FLAGS_RELEASE="-O2 -DNDEBUG"

echo "== build ($JOBS jobs)"
cmake --build "$BUILD" --parallel "$JOBS"

echo "== bundle"
bash "$ROOT/ci/make-msys2-release.sh" "$BUILD/abaddon.exe" "$DIST" "$THEME"

echo
echo "next: copy dist/Abaddon somewhere clean and double-click run.bat"
