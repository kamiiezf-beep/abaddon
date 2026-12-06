# Building the standalone Windows bundle

Two commands, both run inside the MSYS2 **UCRT64** shell, neither needing
Administrator.

```bash
C:\msys64\msys2_shell.cmd -ucrt64
cd /c/path/to/abaddon

bash ci/msys-install-deps.sh     # once, needs the network
bash ci/build-standalone.sh      # every build
```

The result is `dist/Abaddon/`. Copy that folder anywhere — another drive, a
machine with no MSYS2, a USB stick — and double-click `run.bat`.

```bash
THEME=onyx bash ci/build-standalone.sh   # onyx | abyss | slate | nord | mocha | gruvbox
CLEAN=1 bash ci/build-standalone.sh      # wipe build-standalone first
JOBS=4 bash ci/build-standalone.sh
```

## Why UCRT64 and not MINGW64

This used to say `-mingw64`. It cannot any more. As of late 2026 the mingw64
repository is being wound down: 837 packages against ucrt64's 3978, and the
ones this build needs are already gone.

```
pacman -Sl mingw64 | grep gtkmm3    ->  (nothing)
pacman -Sl ucrt64  | grep gtkmm3    ->  mingw-w64-ucrt-x86_64-gtkmm3 3.24.11-1
```

`gtkmm3`, `libhandy`, `libsodium`, `nlohmann-json` and `sqlite3` all 404 in
mingw64. Their old `pkg.tar.zst` files are still listed in the file index at
`repo.msys2.org/mingw/mingw64/`, which makes it look like a mirror problem — it
is not. They are absent from the package database, so pacman refuses them with
`target not found` no matter how many times the database is refreshed.

UCRT64 is the supported successor: same gcc, same GTK, linked against UCRT
instead of MSVCRT. Two naming differences to remember: every package is
`mingw-w64-ucrt-x86_64-*`, and SQLite is `...-sqlite`, not `...-sqlite3`.

Two consequences worth knowing:

- **`uname` cannot be used to detect the environment.** In this MSYS2 build
  `uname -s` prints `MINGW64_NT-10.0` for every environment, including UCRT64
  and MSYS. The guards in both scripts read `MSYSTEM` instead, and the installer
  additionally checks that `gcc` resolves to `/ucrt64/bin/gcc`, because
  `MSYSTEM` can be set by hand while `PATH` points somewhere else.
- **The bundle prefix is derived, not hard-coded.** `make-msys2-release.sh`
  takes the directory of `gcc` and uses its parent as the prefix, then refuses
  anything that is not `/ucrt64`, `/mingw64` or `/clang64`. A stale hard-coded
  `/mingw64` would have produced a bundle with no loaders, no schemas, no icons
  and no CA bundle, and nothing would have said so.


| File | What it does |
| --- | --- |
| `msys-install-deps.sh` | `pacman -S --needed` for the GTK/gtkmm/opus/sodium/rust set, then verifies each tool is on PATH |
| `build-standalone.sh` | checks the toolchain, initialises submodules, configures Ninja, builds, calls the bundler |
| `make-msys2-release.sh` | stages `dist/Abaddon` from the exe plus everything it needs |
| `classify-ldd.sh` | decides what one `ldd` line means: copy, Windows system, missing, msys runtime, unknown |
| `msys-deps.txt` | the old hand-maintained DLL list. **Not used any more** — the bundler derives the set from `ldd` |

## Why the DLL list is derived rather than listed

`msys-deps.txt` drifted. Every GTK package bump could add or rename a DLL and
the bundle would fail on a clean machine with a dialog box that names one
missing file at a time.

`make-msys2-release.sh` walks `ldd` transitively instead: `ldd` the exe, copy
every mingw-prefix dependency, then `ldd` each of those, until the queue is empty.
The set is whatever the toolchain actually produced.

Every line goes through `ci/classify-ldd.sh`, which returns one decision per
dependency and exits non-zero if any of them is not placeable. The earlier
version selected with `awk '/=> \/mingw64/ { print $3 }'` and silently ignored
everything else — and a dependency that *resolves* but is ignored is the worst
case there is: the build succeeds, the bundle looks complete, and the app dies
on a stranger's machine. A `/usr/bin/msys-2.0.dll` dependency did exactly that.
It is now fatal at build time.

Three guards on that walk:

- **`not found` is fatal.** A dependency `ldd` cannot resolve means the bundle
  would be incomplete. The script prints which DLL and exits, rather than
  shipping a folder that breaks somewhere else.
- **an msys-runtime or unplaceable path is fatal**, for the same reason.
- **the queue is keyed by basename**, so a DLL reached by two paths is copied
  once and does not loop.

### The loaders get the same walk

A gdk-pixbuf loader is a plugin, not a dependency of the exe: `pixbufloader_svg.dll`
is `dlopen`ed at runtime, so `ldd` on `abaddon.exe` never reaches it and the walk
above cannot see anything it needs. For a while the bundle shipped a working
copy of `pixbufloader_svg.dll` with no `librsvg` next to it, and GTK aborted the
moment a window asked for an icon-theme icon:

    ensure_surface_for_gicon: assertion failed (icon_size != GTK_ICON_SIZE_INVALID)

Every file the exe needed was present, so nothing caught it. `collect_deps()` is a
function now and runs over `lib/gdk-pixbuf-2.0/<ver>/loaders/*.dll` as well. `ldd`
prints `not found` instead of failing, so the bundler greps for the word rather
than trusting the exit code.

## Asking the CSS parser directly

`GtkCssProvider` drops a rule it cannot parse and, on some errors, abandons the
rest of the file. From outside that looks like "the last half of my stylesheet is
ignored", and the app cannot report it either: `signal_parsing_error` is connected
after the sheet is loaded and before the window exists, so there is nowhere to
show the message.

`tools/` has a 50-line probe that loads a stylesheet and prints the parser's
verdict with a line number:

    gcc -o csscheck csscheck.c $(pkg-config --cflags --libs gtk+-3.0)
    ./csscheck ../themes/onyx.css

It is a development tool, not part of the bundle. `tools/*.exe` is gitignored.


## What the bundle contains and why

| Path | Reason |
| --- | --- |
| `abaddon.exe`, `*.dll` | the build and its transitive closure |
| `res/` | icons, emoji, stock css. `Platform::FindResourceFolder()` returns `"."`, so this must sit next to the exe |
| `fonts/` | `Platform::SetupFonts()` builds a fontconfig from `.\fonts\fonts.template.conf`. Twemoji is 7.4 MB and is copied here only — the duplicate under `res/fonts` is removed |
| `css/main.css` | stock `res/css/main.css` with the chosen theme appended. BOM-free: GTK reads a BOM as part of the first selector and drops the sheet |
| `lib/gdk-pixbuf-2.0/` | image loaders plus a cache generated with **relative** paths, so the folder survives being moved. The bundler fails the build if the generated cache contains a drive letter, because a canonicalised path means every icon disappears the first time the folder is moved |
| `share/glib-2.0/schemas` | `gschemas.compiled`, pointed at by `GSETTINGS_SCHEMA_DIR` |
| `share/icons/Adwaita` | menu and dialog icons |
| `share/themes/Abaddon-<theme>` | the same palette as a GTK theme, so popovers and file choosers match the app |
| `etc/gtk-3.0/settings.ini` | prefers the dark variant. Only read because `run.bat` sets `XDG_CONFIG_DIRS` |
| `etc/ssl/certs/ca-bundle.crt` | TLS |
| `run.bat` | `cd`s to its own folder and sets the environment, then starts the exe |

## The launcher is doing more than it looks

```bat
cd /d "%~dp0"
set "PATH=%~dp0;%PATH%"
set "GDK_PIXBUF_MODULEDIR=%~dp0lib\gdk-pixbuf-2.0\<ver>\loaders"
set "GDK_PIXBUF_MODULE_FILE=%~dp0lib\gdk-pixbuf-2.0\loaders.cache"
set "GSETTINGS_SCHEMA_DIR=%~dp0share\glib-2.0\schemas"
set "GTK_THEME=Abaddon-<theme>"
set "SSL_CERT_FILE=%~dp0etc\ssl\certs\ca-bundle.crt"
set "XDG_DATA_DIRS=%~dp0share"
set "XDG_CONFIG_DIRS=%~dp0etc"
```

Each line is load-bearing:

- **`cd /d "%~dp0"`** — resources resolve to `"."`, so launching from anywhere
  else means no icons, no fonts, no stylesheet.
- **`XDG_DATA_DIRS`** — without it, `GTK_THEME` names a theme GTK cannot find,
  and it falls back to the default *silently*. This was missing and would have
  made the GTK-side theming look like it had never been written.
- **`XDG_CONFIG_DIRS`** — GTK's compiled-in sysconfdir is `<prefix>/etc`, not
  the bundle root, so `etc/gtk-3.0/settings.ini` is only read because of this.
- **the line endings** — the heredoc writes LF and `cmd.exe` tolerates LF batch
  files until it does not, so both launchers are converted with `sed` and then
  checked line by line. The first version of this called `unix2dos` behind
  `command -v`, which is an optional package: on a machine without it the bundle
  shipped LF and said nothing. `sed` is part of the base MSYS2 the script already
  needs.

## Looking at the theme without an account

The app is a Discord client. With no token there is exactly one screen — the
"Nothing open" empty state — so a channel row, a member row, a message, an embed
and a reaction chip cannot be looked at at all, and every one of them carries a
theme rule that could be wrong.

```bat
cd dist\Abaddon
run.bat --stylebook
```

The flag opens a page that is built from the same style classes the real widgets
carry — `channel-list`, `member-list`, `message-container`, `embed`,
`message-input`, `reaction-box` — instead of the client. It is not a mock-up: it
is the same rules against the same class names, so a row that looks wrong here
looks wrong in a guild. It opens no network connection, does no first-run
scrape, and does not read a token.

The window it shows has to be the window passed to `Gtk::Application::run`. The
obvious version constructs the page and then runs the client, and the empty
state draws on top of it — the page is visible behind the client window in the
screenshots that caught it.

Nothing here is a substitute for the real thing. The page cannot show a live
voice call, a typing indicator timing out, an image attachment loading, or a
scroll position under real traffic; those still need an account.

## What has actually been run

The bundle has been built and started. `bash ci/build-standalone.sh` on MSYS2
UCRT64 produces `dist/Abaddon` in one pass — 72 DLLs, the exe, `res/`, `fonts/`,
`css/main.css`, the two launchers — and `run.bat` from that folder opens the
window on this machine with no MSYS2 on `PATH`. The first-run checklist that
used to live here (does it configure, is the closure complete, does the theme
render, does the app open) is answered yes; what is left is the list of things
only a second machine or a logged-in account can show, below.

Two pieces are also tested without a build:

**The launcher.** `run.bat` is generated by the bundler from a
heredoc, and `tests/launcher.test.ps1` reads that heredoc out of the script,
applies the same two substitutions the bundler applies, writes it as CRLF ASCII,
and runs it with `cmd.exe` from an unrelated directory. The final
`start "" "%~dp0abaddon.exe"` is swapped for a probe that dumps `cd` and `set`,
because there is no exe to start.

That proves 41 things, including: the batch parses, it `cd`s into its own folder
rather than wherever it was launched from, the bundle is first on `PATH`, every
one of the six path variables points at a real file inside the folder,
`GTK_THEME` agrees with `etc/gtk-3.0/settings.ini`, and `XDG_CONFIG_DIRS`
actually leads to that ini. It does not prove the app starts, because it cannot.

The same file also walks the dependency list in both directions: every
`find_package(... REQUIRED)` and `pkg_check_modules(... REQUIRED)` in
`CMakeLists.txt` maps to a package `msys-install-deps.sh` installs, and nothing
in that list is installed that CMake does not ask for (tools like `cmake` and
`ninja` excepted — they build the thing rather than link into it).

**The closure classifier** is executed too. `ci/classify-ldd.sh` is POSIX
shell, so `tests/closure.test.ps1` feeds it synthetic `ldd` output — a clean
mingw closure, a `not found`, an msys-runtime dependency, a dependency from
nowhere, an empty input, a CRLF input, and a final line with no trailing
newline. 34 checks, mutation-tested: making the runtime copyable, removing the
`read` EOF guard, always exiting 0, and no longer special-casing `/usr` each
produce failures.

**The CMake 4 policy floor** was found before the first build, and measured
rather than assumed. `subprojects/ixwebsocket` pins
`cmake_minimum_required(VERSION 3.4.1)`. CMake 4.0 did not deprecate that, it
removed it: anything below 3.5 is a hard configure error. MSYS2 ships cmake
4.5.1 and has no `ixwebsocket` package, so `find_package(IXWebSocket QUIET)`
always fails and line 29 always takes the submodule path.

Reproduced here with cmake 4.4.3 on a two-line tree that mirrors the shape
(`project(... NONE)` plus an `add_subdirectory` of a child pinned to 3.4.1):

```
# no flag
CMake Error at old/CMakeLists.txt:1 (cmake_minimum_required):
  Compatibility with CMake < 3.5 has been removed from CMake.
  Or, add -DCMAKE_POLICY_VERSION_MINIMUM=3.5 to try configuring anyway.
exit 1

# with -DCMAKE_POLICY_VERSION_MINIMUM=3.5
CMake Warning (deprecated) ... -- Configuring done -- Generating done
exit 0
```

`build-standalone.sh` now passes that flag, and the other submodules were
checked against their pinned commits: keychain 3.12.4, mlspp 3.13, libdave/cpp
3.20, top level 3.16. All safe. The flag is a compatibility default, not a
change to how anything compiles, and the comment above it says to drop it once
ixwebsocket bumps its minimum.

**The shell scripts themselves** are covered by `tests/buildflags.test.ps1`
(36 checks), which needs no MSYS2 because none of what it checks requires one:
the configure passes the policy flag and the floor is at least 3.5; the flag is
on the same `cmake` invocation as `-S`, since a flag on another line does
nothing; the comment still names ixwebsocket, so the next person does not delete
it as cargo cult; every tool in the preflight `for tool in ...` loop maps to a
package the installer installs — `pkg-config` to `pkgconf`, `gcc` to the
toolchain group, `rustc` to `mingw-w64-x86_64-rust`; no duplicate or
version-suffixed package names; the toolchain is requested as a group because
that is what it is; submodules are initialised before the configure rather than
after it. Mutation-tested five ways.

The rest is checked by reading, not running:

- `bash -n` on all three scripts — they parse.
- LF endings and a clean `#!/usr/bin/env bash` shebang, enforced by
  `.gitattributes` because `core.autocrlf` would otherwise write a CRLF shebang
  that MSYS2 rejects with `bad interpreter`.
- every repo-relative path the bundler reads exists: `res/`, `res/fonts`
  (including `conf.d` and `fonts.template.conf`), `res/css/main.css`,
  `themes/<name>.css`.
- the app's own expectations, read from the source: `FindResourceFolder()` is
  `"."`, `SetupFonts()` opens `.\fonts\fonts.template.conf`, the default sheet
  is `css/main.css`.
- every `find_package(... REQUIRED)` in `CMakeLists.txt` is reachable from a
  package `msys-install-deps.sh` installs, directly or through
  `mingw-w64-x86_64-curl`.
- every package name in `msys-install-deps.sh` resolves against the live
  `repo.msys2.org` index — 17 of 18 as `.pkg.tar.zst` files, and
  `mingw-w64-x86_64-toolchain` as a pacman **group** (listed under `/groups`,
  no package page; it has no file of its own, which is why the index search
  misses it). Version numbers observed on the day: cmake 4.5.1, ninja 1.13.2,
  gtkmm3 3.24.10, libhandy 1.8.3, libsodium 1.0.22, opus 1.6.1, curl 8.23.0,
  openssl 4.1.1, zlib 1.4, sqlite3 3.54.1, nlohmann-json 3.12.0, spdlog 1.17.0,
  rust 1.99.1, ca-certificates 20261123. MSYS2 ships no `ixwebsocket`,
  `keychain`, `mlspp` or `libdave`, so all four always build from their
  submodules; it does ship `rnnoise` and `libsodium`.

What that does **not** cover: whether the build configures, whether the DLL
closure is complete, whether the theme renders, whether the app opens. Those
need the first real run.

## Two things about the window frame that only show up at runtime

**A themed CSD window has no resize border.** GTK3 asks the decoration node
for its shadow extents and uses that number as the width of the draggable
frame; `themes/build.mjs` paints a 1px border and no shadow, so the number is
zero and every edge drag lands on the widget underneath. `MainWindow` lays six
`Gtk::EventBox` strips over the content — five pixels for the left, right and
bottom edges, ten for the bottom corners — and calls `begin_resize_drag` with
the edge under the press. The top edge and the two top corners are hit-tested
by the header bar's own press handler, because a titlebar is not part of the
content area and an overlay added to the content cannot reach it. Corners are
added after edges: a later overlay child sits above an earlier one, and the
reverse order gives the edges the corners.

The header bar has to stay the window's direct titlebar. Wrapping it in a
`Gtk::Overlay` to get a strip over the top edge works visually and breaks two
things silently: `GtkWindow` only calls `gtk_header_bar_set_window` when it is
handed the header bar itself, and without that link the bar draws no title at
all, and its own maximize button never changes state. The blank title strip on
a fresh launch was that, not a CSS colour.

**A resize by the system sizing loop delivers no configure event.** Watching
for `Gtk::Window::signal_configure_event` catches the maximize and nothing
else, so the saved size never changed after a drag. The size is read from
`m_main_box.signal_size_allocate` instead, which fires for every allocation,
and the configure handler is kept as a fallback. A maximized window reports the
screen there too, so both handlers bail while `is_maximized()` is true or the
saved state says maximized — otherwise the maximized size becomes the size
that is restored on the next launch.

**`set_default_size` sizes the content, and the height you can read is the
window.** Saving `get_height()` and handing it back to `set_default_size` makes
each launch one title strip taller than the last — 662, then 705, then 748 —
until the window is off the screen. The saved pair is the content box's
allocation, which is why `[gui] window_width=1018 window_height=619` comes back
as a 1020x662 window: 1018 + the 1px border each side, 619 + the 41px title
strip and the border. That is also why the screen clamp in `RestoreGeometry`
reserves 48px instead of the full height.

Both were verified by moving the real window with synthetic input and reading
the rectangle back: right, bottom, left, top and the bottom-right corner each
changed the window, and the width and height were in `abaddon.ini` two seconds
later.

Then there is the notice. The one-time "connection details could not be
fetched" dialog is modal, so a probe that clicks the wrong place leaves it open
and every later synthetic click goes nowhere. Every resize run after the first
one looked broken for that reason alone. Put `setup_warned=true` in `[discord]`
before probing anything.

## If the first run fails

| Symptom | Likely cause |
| --- | --- |
| `missing gcc` / `missing pkg-config` | `msys-install-deps.sh` was not run, or you are in the MSYS shell rather than UCRT64 |
| `Compatibility with CMake < 3.5 has been removed` | cmake is 4.x and `-DCMAKE_POLICY_VERSION_MINIMUM=3.5` was dropped from `build-standalone.sh` |
| configure cannot find a submodule target | `git submodule update --init --recursive` did not run; `build-standalone.sh` does it, a plain `cmake` does not |
| `unresolved dependencies for ...` | a package is half-installed. `pacman -S --needed` again |
| window opens with no icons or fonts | `run.bat` was not used, so the working directory is wrong |
| menus and dialogs are light while the app is dark | `XDG_DATA_DIRS` is not reaching the process |
| theme looks like stock | `css/main.css` was not regenerated, or `gui.css` in `abaddon.ini` names something else |
| `bad interpreter: bash\r` | `.gitattributes` was bypassed on checkout. `git add --renormalize .` |
