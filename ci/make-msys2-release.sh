#!/usr/bin/env bash
# Stages a folder that runs on a clean Windows machine with no MSYS2, no GTK
# and no installer.
#
#   bash ci/make-msys2-release.sh <abaddon.exe> <output-dir> [theme]
#
# What goes in and why:
#
#   abaddon.exe          the build
#   *.dll                the transitive closure of ldd on the exe, so the set is
#                        whatever this toolchain actually produced rather than a
#                        hand-maintained list that drifts with every version bump
#   res/                 icons, emojis, stock css. Windows resolves resources to
#                        "." so this must sit next to the exe and the launcher
#                        must cd there
#   fonts/               Abaddon builds its own fontconfig at startup from
#                        .\fonts, Twemoji included
#   css/main.css         stock sheet + the chosen theme, concatenated in that
#                        order, BOM-free, because GTK treats a BOM as part of the
#                        first selector and drops the sheet
#   lib/gdk-pixbuf-2.0   image loaders; the cache is generated with relative
#                        paths so the folder can be moved or renamed
#   share/glib-2.0       compiled schemas
#   share/icons/Adwaita  stock icons for menus and dialogs
#   share/themes         the same theme as a GTK theme, so popups and menus
#                        outside the app's own stylesheet match. GTK only finds
#                        it if XDG_DATA_DIRS includes ./share, which run.bat
#                        sets - otherwise GTK_THEME names a theme it cannot see
#                        and quietly falls back to the default
#   etc/ssl/certs        CA bundle for TLS
#   etc/gtk-3.0          settings.ini pointing at the bundled theme. GTK only
#                        reads this if XDG_CONFIG_DIRS includes ./etc, which is
#                        why run.bat sets it - GTK's own compiled-in sysconfdir
#                        is /mingw64/etc, not the bundle root
#   run.bat              sets cwd and the few env vars, then starts the exe
set -euo pipefail

EXE="${1:?usage: make-msys2-release.sh <abaddon.exe> <output-dir> [theme]}"
OUT="${2:?usage: make-msys2-release.sh <abaddon.exe> <output-dir> [theme]}"
THEME="${3:-onyx}"

MINGW=/mingw64
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ ! -f "$EXE" ]; then
    echo "no executable at $EXE" >&2
    exit 1
fi
if [ ! -f "$ROOT/themes/$THEME.css" ]; then
    echo "no theme '$THEME' in $ROOT/themes" >&2
    exit 1
fi

echo "staging $OUT"
rm -rf "$OUT"
mkdir -p "$OUT"

cp -f "$EXE" "$OUT/abaddon.exe"

# ---- dll closure -----------------------------------------------------------
# ldd on the exe, then on every dll that lands, until nothing new resolves.
# This is why the bundle does not need a hand-written dependency list: the set
# is derived from the binaries, so a package bump cannot silently drop a dll.
#
# Every line of ldd output is classified by ci/classify-ldd.sh before anything
# is copied. Selecting with a pattern and ignoring the rest is how a bundle ends
# up complete-looking and dead on a clean machine.

declare -A SEEN=()
queue=("$OUT/abaddon.exe")
count=0

while [ ${#queue[@]} -gt 0 ]; do
    current="${queue[0]}"
    queue=("${queue[@]:1}")

    deps="$(ldd "$current" 2>/dev/null || true)"

    if ! decisions="$(printf '%s\n' "$deps" | bash "$ROOT/ci/classify-ldd.sh")"; then
        echo "unusable dependencies for $(basename "$current"):" >&2
        printf '%s\n' "$decisions" | grep -v '^copy' | sed 's/^/  /' >&2
        echo "the bundle would not run on a clean machine. fix the msys2 packages first." >&2
        exit 1
    fi

    while IFS=$'\t' read -r kind dll; do
        [ "$kind" = "copy" ] || continue
        [ -z "$dll" ] && continue
        base="$(basename "$dll")"
        [ -n "${SEEN[$base]:-}" ] && continue
        SEEN[$base]=1
        cp -f "$dll" "$OUT/$base"
        count=$((count + 1))
        queue+=("$OUT/$base")
    done <<< "$decisions"
done

echo "  $count dlls"

# ---- resources -------------------------------------------------------------

cp -r "$ROOT/res" "$OUT/res"
# res/fonts is 7.4 MB of Twemoji. The app reads it from ./fonts, not ./res/fonts,
# so the copy under res/ would only be dead weight in the bundle.
rm -rf "$OUT/res/fonts"
cp -r "$ROOT/res/fonts" "$OUT/fonts"

# ---- the app stylesheet ----------------------------------------------------

STOCK="$ROOT/res/css/main.css"
if [ ! -f "$STOCK" ]; then
    echo "no stock sheet at $STOCK" >&2
    exit 1
fi

mkdir -p "$OUT/css"
{
    printf '/* stock stylesheet: res/css/main.css */\n'
    cat "$STOCK"
    printf '\n\n/* theme: %s */\n' "$THEME"
    cat "$ROOT/themes/$THEME.css"
    printf '\n'
} > "$OUT/css/main.css"

# ---- gdk-pixbuf ------------------------------------------------------------
# The cache is generated from relative paths and the launcher cds to the bundle
# root, so the folder survives being moved to another machine or drive letter.

PIXBUF_VERSION="$(ls -1 "$MINGW/lib/gdk-pixbuf-2.0" 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' || true)"
if [ -z "$PIXBUF_VERSION" ]; then
    echo "no gdk-pixbuf version folder under $MINGW/lib/gdk-pixbuf-2.0" >&2
    exit 1
fi
# Two version folders would mean picking one at random and copying loaders that
# do not match the libgdk_pixbuf the closure just picked up.
if [ "$(printf '%s\n' "$PIXBUF_VERSION" | wc -l)" -ne 1 ]; then
    echo "more than one gdk-pixbuf version under $MINGW/lib/gdk-pixbuf-2.0:" >&2
    printf '%s\n' "$PIXBUF_VERSION" | sed 's/^/  /' >&2
    echo "remove the stale one, or pin the version here." >&2
    exit 1
fi
mkdir -p "$OUT/lib/gdk-pixbuf-2.0/$PIXBUF_VERSION/loaders"
cp -f "$MINGW/lib/gdk-pixbuf-2.0/$PIXBUF_VERSION/loaders/"*.dll \
      "$OUT/lib/gdk-pixbuf-2.0/$PIXBUF_VERSION/loaders/"

(
    cd "$OUT"
    loaders=""
    for dll in lib/gdk-pixbuf-2.0/"$PIXBUF_VERSION"/loaders/*.dll; do
        loaders="$loaders $dll"
    done
    gdk-pixbuf-query-loaders.exe $loaders > lib/gdk-pixbuf-2.0/loaders.cache
)

# The relative-path trick above only works if the tool echoes what it was given.
# If a future gdk-pixbuf canonicalises the argument, the cache would carry this
# machine's absolute path and every icon would vanish the moment the folder was
# moved or copied to another drive - with no error, because the loaders are
# still there, just at a path that no longer exists. Catch it while it is still
# a build failure.
if grep -qE '"[A-Za-z]:[\\/]|"/mingw64/' "$OUT/lib/gdk-pixbuf-2.0/loaders.cache"; then
    echo "the loaders cache contains absolute paths:" >&2
    grep -nE '"[A-Za-z]:[\\/]|"/mingw64/' "$OUT/lib/gdk-pixbuf-2.0/loaders.cache" | sed 's/^/  /' >&2
    echo "the bundle would lose every icon when moved. rewrite them relative first." >&2
    exit 1
fi

# ---- schemas ---------------------------------------------------------------

mkdir -p "$OUT/share/glib-2.0/schemas"
cp -f "$MINGW/share/glib-2.0/schemas/gschemas.compiled" "$OUT/share/glib-2.0/schemas/"

# ---- icons -----------------------------------------------------------------

mkdir -p "$OUT/share/icons"
cp -r "$MINGW/share/icons/Adwaita" "$OUT/share/icons/Adwaita"
gtk-update-icon-cache -f -t "$OUT/share/icons/Adwaita" >/dev/null 2>&1 || true

# ---- gtk theme -------------------------------------------------------------
# Same palette as the app sheet, so menus, popovers and dialogs that are drawn
# by GTK rather than by the app do not fall back to Adwaita light.

mkdir -p "$OUT/share/themes/Abaddon-$THEME/gtk-3.0"
{
    printf '/* generated from themes/%s.css */\n\n' "$THEME"
    cat "$ROOT/themes/$THEME.css"
} > "$OUT/share/themes/Abaddon-$THEME/gtk-3.0/gtk.css"

mkdir -p "$OUT/etc/gtk-3.0"
printf '[Settings]\ngtk-theme-name=Abaddon-%s\ngtk-application-prefer-dark-theme=1\n' "$THEME" \
    > "$OUT/etc/gtk-3.0/settings.ini"

# ---- tls -------------------------------------------------------------------

mkdir -p "$OUT/etc/ssl/certs"
cp -f "$MINGW/etc/ssl/certs/ca-bundle.crt" "$OUT/etc/ssl/certs/"

# ---- launcher --------------------------------------------------------------
# cd first: Windows resolves the resource folder to ".", and Abaddon reads
# fonts, css and res relative to that. No PATH edits outside this process, no
# registry, no install, nothing that needs Administrator.

cat > "$OUT/run.bat" <<'BAT'
@echo off
setlocal
cd /d "%~dp0"
set "PATH=%~dp0;%PATH%"
set "GDK_PIXBUF_MODULEDIR=%~dp0lib\gdk-pixbuf-2.0\PIXBUF_VERSION\loaders"
set "GDK_PIXBUF_MODULE_FILE=%~dp0lib\gdk-pixbuf-2.0\loaders.cache"
set "GSETTINGS_SCHEMA_DIR=%~dp0share\glib-2.0\schemas"
set "GTK_THEME=Abaddon-THEME"
set "SSL_CERT_FILE=%~dp0etc\ssl\certs\ca-bundle.crt"
set "XDG_DATA_DIRS=%~dp0share"
set "XDG_CONFIG_DIRS=%~dp0etc"
start "" "%~dp0abaddon.exe"
BAT

sed -i "s/Abaddon-THEME/Abaddon-$THEME/" "$OUT/run.bat"
sed -i "s/PIXBUF_VERSION/$PIXBUF_VERSION/" "$OUT/run.bat"

# cmd.exe is tolerant of LF-only batch files until it is not. This one is the
# whole delivery mechanism, so make it CRLF rather than find out on a stranger's
# machine.
if command -v unix2dos >/dev/null 2>&1; then
    unix2dos -q "$OUT/run.bat"
fi

# ---- manifest --------------------------------------------------------------

{
    printf 'Abaddon standalone bundle\n'
    printf 'theme        %s\n' "$THEME"
    printf 'built        %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'dlls         %s\n' "$count"
    printf 'gcc          %s\n' "$(gcc --version | head -n 1)"
    printf 'gtk          %s\n' "$(pkg-config --modversion gtk+-3.0)"
    printf 'gtkmm        %s\n' "$(pkg-config --modversion gtkmm-3.0)"
    printf 'opus         %s\n' "$(pkg-config --modversion opus)"
    printf '\nrun it with run.bat. nothing outside this folder is required.\n'
} > "$OUT/BUILD.txt"

echo
echo "bundle ready: $OUT"
echo "  abaddon.exe        $(du -h "$OUT/abaddon.exe" | cut -f1)"
echo "  total              $(du -sh "$OUT" | cut -f1)"
echo "  sanity: run run.bat on a machine with no MSYS2 installed"
