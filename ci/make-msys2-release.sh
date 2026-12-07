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
#   css/main.stock.css   the stock sheet on its own, so themes/apply.ps1 has an
#                        untouched base to re-apply from or revert to after a
#                        rebuild. Without it the only base is css/main.css, which
#                        is already stock + theme, and applying twice doubles the
#                        whole sheet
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
#                        is <prefix>/etc, not the bundle root
#   run.bat              sets cwd and the few env vars, then starts the exe
set -euo pipefail

EXE="${1:?usage: make-msys2-release.sh <abaddon.exe> <output-dir> [theme]}"
OUT="${2:?usage: make-msys2-release.sh <abaddon.exe> <output-dir> [theme]}"
THEME="${3:-onyx}"

# The MSYS2 install prefix, derived from the compiler rather than hard-coded.
# The mingw64 environment only has 837 packages now and is missing gtkmm3,
# libhandy, libsodium, nlohmann-json and sqlite3, so the build runs in UCRT64,
# whose prefix is /ucrt64. Deriving it means the bundler keeps working if that
# moves again, and it fails loudly here rather than producing a bundle with no
# loaders, no schemas and no icons.
GCC_PATH="$(command -v gcc || true)"
if [ -z "$GCC_PATH" ]; then
    echo "no gcc on PATH - run ci/msys-install-deps.sh first" >&2
    exit 1
fi
MINGW="$(cd "$(dirname "$GCC_PATH")/.." && pwd)"
case "$MINGW" in
    /ucrt64|/mingw64|/clang64) ;;
    *)
        echo "gcc resolves to $GCC_PATH, which is not inside an MSYS2 mingw prefix" >&2
        exit 1
        ;;
esac
echo "prefix $MINGW (from $GCC_PATH)"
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
count=0

# Takes any number of paths, walks ldd on each, and copies every dll the
# classifier says to copy - then walks those too, until nothing new resolves.
# Called once for the exe and once for the gdk-pixbuf loaders: a loader is a
# plugin, not a dependency of the exe, so nothing in the exe's closure points at
# librsvg. Without the second call the svg loader ships with an unresolved
# import and GTK aborts the moment it asks for an icon-theme icon.
collect_deps() {
    local queue=("$@")

    while [ ${#queue[@]} -gt 0 ]; do
        local current="${queue[0]}"
        queue=("${queue[@]:1}")

        local deps decisions
        # A hung ldd is worse than a missing line: the build sits on a pipe with
        # no output and no error, which is what happened once here - the bundler
        # stalled for minutes at 70 dlls and said nothing. 60s is two orders of
        # magnitude over the real cost (ldd on the exe is ~0.3s), so a timeout
        # means something is genuinely wrong, and the classifier reports it as a
        # missing dependency instead of the build waiting forever.
        deps="$(timeout 60 ldd "$current" 2>/dev/null || true)"

        if ! decisions="$(printf '%s\n' "$deps" | bash "$ROOT/ci/classify-ldd.sh")"; then
            echo "unusable dependencies for $(basename "$current"):" >&2
            printf '%s\n' "$decisions" | grep -v '^copy' | sed 's/^/  /' >&2
            echo "the bundle would not run on a clean machine. fix the msys2 packages first." >&2
            exit 1
        fi

        local kind dll base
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
}

collect_deps "$OUT/abaddon.exe"
echo "  $count dlls"

# ---- resources -------------------------------------------------------------
# The repository's resource root is res/, and inside it sits another res/ - that
# inner one is what upstream installs as <prefix>/res, alongside <prefix>/css and
# <prefix>/fonts. Copying the outer folder wholesale put emojis.db at
# res/res/emojis.db, which the app never looks at: GetResPath() is
# FindResourceFolder() + "/res", so it opens ./res/emojis.db, finds nothing,
# and sqlite3_open helpfully creates an empty database instead of failing. The
# prepare inside then fails and the app opens with "The emoji file couldn't be
# loaded!". Flattening the inner folder is the fix.
mkdir -p "$OUT/res"
cp -r "$ROOT/res/res/." "$OUT/res/"

# res/fonts is 7.4 MB of Twemoji. The app reads it from ./fonts, not ./res/fonts.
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

# Ship the untouched sheet beside the themed one. themes/apply.ps1 prefers this
# copy over css/main.css precisely because css/main.css is stock + theme - and
# without it a rebuilt bundle has no base to re-apply from or revert to. The
# old behaviour: apply twice and the sheet doubled, -Revert died on a missing
# backup, and the only stock copy lived in res/ which the bundle does not carry.
cp "$STOCK" "$OUT/css/main.stock.css"

# The tray icon is loaded at runtime from res/icon.png: gtk asked the icon theme
# for "discord" before, which nothing in this bundle provides, so [gui]
# hide_to_tray produced a hidden window with a blank tray cell.
cp "$ROOT/res/desktop/icon-64.png" "$OUT/res/icon.png"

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

# The svg loader pulls in librsvg, cairo, pango and their friends - none of
# which the exe links directly, so the walk above never sees them. Run the same
# closure over the loaders, or the bundle ships a loader dll whose imports do
# not resolve and GTK aborts on the first icon it tries to draw.
collect_deps "$OUT"/lib/gdk-pixbuf-2.0/"$PIXBUF_VERSION"/loaders/*.dll
echo "  $count dlls total"

# ldd does not fail on a missing dependency, it prints "not found" and carries
# on. That is exactly the state the bundle was in before the loader pass above
# existed: every file present, one import unresolved, and the app dying on an
# assertion the moment a window asked for an icon. Check the word, not the exit
# code.
for loader in "$OUT"/lib/gdk-pixbuf-2.0/"$PIXBUF_VERSION"/loaders/*.dll; do
    if ldd "$loader" 2>/dev/null | grep -q 'not found'; then
        echo "unresolved imports for $(basename "$loader"):" >&2
        ldd "$loader" 2>/dev/null | grep 'not found' | sed 's/^/  /' >&2
        echo "the loader would fail to load and GTK would abort on the first icon." >&2
        exit 1
    fi
done

(
    cd "$OUT"
    loaders=""
    for dll in lib/gdk-pixbuf-2.0/"$PIXBUF_VERSION"/loaders/*.dll; do
        loaders="$loaders $dll"
    done
    gdk-pixbuf-query-loaders.exe $loaders > lib/gdk-pixbuf-2.0/loaders.cache

    # gdk-pixbuf-query-loaders on Windows canonicalises its arguments even when
    # handed relative paths, so the cache comes out carrying this machine's
    # absolute path. It has always been like this - the guard below is what
    # caught it - so the paths are rewritten back to relative here. pwd -W is
    # the Windows form of the current directory, which is what the tool emits.
    win_prefix="$(pwd -W)"
    sed -i "s|$win_prefix/||g" lib/gdk-pixbuf-2.0/loaders.cache
)

# The relative-path trick above only works if the tool echoes what it was given.
# If a future gdk-pixbuf canonicalises the argument, the cache would carry this
# machine's absolute path and every icon would vanish the moment the folder was
# moved or copied to another drive - with no error, because the loaders are
# still there, just at a path that no longer exists. Catch it while it is still
# a build failure.
if grep -qE '"[A-Za-z]:[\\/]|"/mingw64/|"/ucrt64/' "$OUT/lib/gdk-pixbuf-2.0/loaders.cache"; then
    echo "the loaders cache contains absolute paths:" >&2
    grep -nE '"[A-Za-z]:[\\/]|"/mingw64/|"/ucrt64/' "$OUT/lib/gdk-pixbuf-2.0/loaders.cache" | sed 's/^/  /' >&2
    echo "the bundle would lose every icon when moved. rewrite them relative first." >&2
    exit 1
fi

# The same cache, at the path gdk-pixbuf looks in when nothing tells it
# otherwise. run.bat exports GDK_PIXBUF_MODULE_FILE and points at the copy
# above; a user who double-clicks abaddon.exe - which is the obvious thing to
# click, and what a shortcut would point at - has no such variable, and
# gdk-pixbuf then falls back to <prefix>/lib/gdk-pixbuf-2.0/<version>/loaders.cache.
# With the cache only at the other path that lookup fails silently: every SVG
# icon in the theme stops loading, so the DM button, the folder chevron, the mic
# and deafen markers, the composer's send glyph and the check on a checked menu
# item all draw as blank space. The only trace is one GTK warning on stderr the
# first time a menu opens, and a launched-from-a-shortcut user never sees stderr.
#
# Two copies of a 4 KB text file, so the app works however it is started. The
# paths inside are relative to the bundle root either way.
mkdir -p "$OUT/lib/gdk-pixbuf-2.0/$PIXBUF_VERSION"
cp -f "$OUT/lib/gdk-pixbuf-2.0/loaders.cache" "$OUT/lib/gdk-pixbuf-2.0/$PIXBUF_VERSION/loaders.cache"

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
# gtk-dialogs-use-header is the difference between a dark app with white
# dialog captions and a dark app. When it is false - and GTK's own default on
# Windows is false, regardless of what Adwaita asks for - GtkDialog falls back to
# a native Win32 caption, which DWM paints in the system light colour and CSS
# cannot reach. Turning it on gives every dialog a GTK headerbar instead, which
# the theme already styles. It also means the dialog title, buttons and close
# control all follow the sheet on every platform rather than only on the ones
# where CSD happens to be the default.
#
# The rest are the small set of settings that make GTK look deliberate rather
# than default: dark variant, and no GTK-drawn focus rectangles fighting the
# theme's own.
{
    printf '[Settings]\n'
    printf 'gtk-theme-name=Abaddon-%s\n' "$THEME"
    printf 'gtk-application-prefer-dark-theme=1\n'
    printf 'gtk-dialogs-use-header=1\n'
    printf 'gtk-enable-animations=1\n'
    printf 'gtk-primary-button-warps-slider=0\n'
} > "$OUT/etc/gtk-3.0/settings.ini"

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
start "" "%~dp0abaddon.exe" %*
BAT

# A second launcher that keeps a console open. The exe is linked as a GUI
# subsystem binary, so run.bat produces no window - which is what you want until
# it fails to start and you have nothing to read. This one keeps the log stream
# in front of you and pauses on exit, so a missing DLL is a message instead of a
# window that never appears.
cat > "$OUT/run-console.bat" <<'BAT'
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
"%~dp0abaddon.exe" %* 2>&1
echo.
echo abaddon exited with %ERRORLEVEL%
pause
BAT

sed -i "s/Abaddon-THEME/Abaddon-$THEME/" "$OUT/run-console.bat"
sed -i "s/PIXBUF_VERSION/$PIXBUF_VERSION/" "$OUT/run-console.bat"

# The stylebook is the other half of the app and it is behind a flag, so it is
# reachable only by someone who already knows the flag exists. A launcher next to
# run.bat costs one file and makes the theme reviewable by double-clicking; the
# alternative was a menu entry, which is a permanent control for a developer page.
cat > "$OUT/stylebook.bat" <<'BAT'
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
start "" "%~dp0abaddon.exe" --stylebook
BAT

sed -i "s/Abaddon-THEME/Abaddon-$THEME/" "$OUT/stylebook.bat"
sed -i "s/PIXBUF_VERSION/$PIXBUF_VERSION/" "$OUT/stylebook.bat"

sed -i "s/Abaddon-THEME/Abaddon-$THEME/" "$OUT/run.bat"
sed -i "s/PIXBUF_VERSION/$PIXBUF_VERSION/" "$OUT/run.bat"

# cmd.exe is tolerant of LF-only batch files until it is not. This one is the
# whole delivery mechanism, so make it CRLF rather than find out on a stranger's
# machine.
#
# This used to call unix2dos behind `command -v`, which meant a machine without
# the dos2unix package shipped LF and said nothing. sed is part of the base MSYS2
# this script already requires, so the conversion cannot be skipped.
for bat in "$OUT/run.bat" "$OUT/run-console.bat" "$OUT/stylebook.bat"; do
    sed -i 's/$/\r/' "$bat"

    # Fail here rather than deliver a launcher with the wrong line endings.
    lines=$(wc -l < "$bat")
    crs=$(grep -c $'\r' "$bat" || true)
    if [ "$lines" -eq 0 ] || [ "$lines" -ne "$crs" ]; then
        echo "$(basename "$bat"): $crs of $lines lines end with CRLF, expected all" >&2
        exit 1
    fi
done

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
    printf 'run-console.bat keeps a terminal open when it fails to start.\n'
    printf 'stylebook.bat opens the theme page, with no Discord account needed.\n'
} > "$OUT/BUILD.txt"

echo
echo "bundle ready: $OUT"
echo "  abaddon.exe        $(du -h "$OUT/abaddon.exe" | cut -f1)"
echo "  total              $(du -sh "$OUT" | cut -f1)"
echo "  sanity: run run.bat on a machine with no MSYS2 installed"
