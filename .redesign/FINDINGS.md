# Findings

What the code actually is, verified by reading it and by running it. Every line
here is checkable. Where a brief assumption did not survive contact, it says so.

Verified on 2026-12-10 against `master` at `548ceb2`.

## Build system

- CMake, single top-level `CMakeLists.txt`. Ninja generator.
- Windows build command:
  `C:\Users\vuurth\msys64\msys2_shell.cmd -ucrt64 -defterm -no-start -here -c "cd /c/Users/vuurth/Desktop/ollie-tools/abaddon && ninja -C build-standalone"`
- Output: `build-standalone\abaddon.exe`. Nothing is installed; the exe runs
  next to a `dist\Abaddon` folder holding the runtime.
- Flags in the working configuration: Release, `WITH_VOICE`, `WITH_LIBHANDY`,
  `WITH_KEYCHAIN`, `WITH_QRLOGIN`, `RIGHT_TO_LEFT` off.

## UI toolkit

- **gtkmm 3** (GTK 3), `libhandy 1`. Not GTK4, so no `GtkMedia`, no CSS
  variables in the GTK4 sense, no `reduce-motion` media query.
- Precompiled header on `<gtkmm.h>`, `src/abaddon.hpp`, `src/util.hpp`.
- Every window is a plain `Gtk::Window` subclass. The main window is
  `src/windows/mainwindow.cpp`, 1200x690 default, geometry saved and restored.
- **No minimum window size is set anywhere.** `set_size_request` does not appear
  in `mainwindow.cpp`. The 600px and 800px breakpoints in the brief have nothing
  stopping the window from being dragged narrower, which is why the responsive
  work needs a minimum size first.

## Styling and theming

This is the part the brief could not know, and it changes the implementation
order.

- The stylesheet is **one file**, `css\<gui.css setting>` relative to the exe.
  `res\css\main.css` is the stock sheet; `dist\Abaddon\css\main.css` is the
  live one.
- A theme is **not** a GTK theme. `themes\build.mjs` generates six palettes
  (`slate`, `abyss`, `nord`, `mocha`, `gruvbox`, `onyx`) from one template plus
  a colour map, and `themes\apply.ps1 -Theme <name> -InstallDir <dir>`
  **concatenates** the stock sheet and the palette into `css\main.css`, keeping a
  `css\main.stock.css` backup.
- So there are two layers, and the second one is generated from a source of
  truth that is checked in. Editing `dist\Abaddon\css\main.css` directly is
  editing a build product and it will be overwritten.
- The live palette today is **onyx**: true black `#000000`, champagne accent
  `#e8c87a`. The brief's Ink & Brass is a different system, not a tint of it.
- `themes\tests\theme.test.mjs` fails if a sheet styles a class the source does
  not apply, and `themes\tests\cascade.test.mjs` fails if the appended-sheet
  cascade assumptions stop holding. Both must stay green.
- GTK3 silently drops `background-size`, `background-position` and
  `background-repeat`. Any effect built on those three is a no-op here. This is
  already written down in the theme source because it cost time once.
- An **unstyled widget falls back to Adwaita**, and Adwaita is light-on-dark
  coloured. That is how every `GtkScale` in the voice window ended up invisible:
  present, sized, clickable, painted within four grey levels of the black behind
  it. Any new widget class needs a rule, and the contrast tool below exists to
  prove the rule is readable rather than merely present.

## Settings

- One store: `src/settings.cpp`, `AddSetting(section, key, default, &field)`.
  File is `abaddon.ini` beside the exe.
- The redesign's whole footprint already partly exists:
  - `gui/animations` (bool, default true) exists as `Settings::ShowAnimations`.
    The brief wants Follow system / On / Off, which is a three-state migration of
    an existing bool. Migrate `true` -> On, `false` -> Off, absent -> Follow
    system.
  - `gui/font_scale` (double, default -1.0 meaning follow system) exists as
    `Settings::FontScale`. The brief's 90-130% chat scaling maps onto it.
  - `gui/css` names the sheet. The brief's Theme (Ink / True Black) is this key,
    pointing at two sheet files. It already exists and must not be reset.
- Two client instances writing one ini was a real bug and was fixed. Do not
  reintroduce a second writer.

## Icons

- No custom icon set is bundled. Symbols come from `gtk_icon_theme_load_icon`,
  which resolves against the bundled Adwaita. `object-select-symbolic` was
  verified to load, and its failure mode is already logged at startup.
- Practical consequence: the monoline set the brief asks for is available as
  Adwaita symbolic names without adding a dependency. Adding an icon font or an
  SVG pack is a new dependency and needs the written reason.

## Fonts

- `fonts\` ships **Twemoji 15.0.3 only**. There is no UI font bundled, so the
  app uses the system font through fontconfig.
- Bundling IBM Plex Sans means adding the `.ttf` files plus a fontconfig
  entry in `fonts\conf.d`, and the licence file next to them. That is allowed by
  the brief but it is a packaging change, and `tests\closure.test.ps1` walks the
  dist tree, so it will notice.

## Testing

- `tests\run-all.ps1` runs twelve suites: recording, ghost mode, voice, startup,
  packaging, themes, theme cascade, theme installer, patches, bundle closure,
  launcher, build scripts.
- Two kinds: `*.test.mjs` (node, static assertions over source text) and
  `*.test.ps1` (powershell, real file and bundle checks against `dist`).
- **They are source-text assertions.** They prove a line is present, not that a
  pixel is right. That is exactly the gap the QA harness fills, which is why the
  contrast, shot and performance tools are FreeBuff's first order.
- Packaging is checked: `tests\packaging.test.mjs` (182 checks) and
  `tests\closure.test.ps1`.

## Runtime harness on this machine

- Screenshot: `user32!PrintWindow(hwnd, hdc, 2)` into a `Bitmap`, works on the
  main window and on popups. Popups are `gdkWindowTemp`, menus included.
- Window enumeration: `EnumWindows` filtered on `GetWindowThreadProcessId` and
  class `gdkWindowToplevel`.
- Input: `SetCursorPos` + `mouse_event`, `0x0002`/`0x0004` for click,
  `0x0008`/`0x0010` for right-click.
- The app logs to stdout; run it with `Start-Process -RedirectStandardOutput`.
  `View > Reload CSS` reloads the sheet live, and the app also watches the file.
- Screen is 1366x768 and the desktop is usually in use. A blind click is not a
  test: a click aimed at "somewhere to dismiss a popup" landed on the voice
  window's test button and started a tone in a live call. Every coordinate in a
  probe must be derived from a window rect read at that moment.

## The three questions Claude asked the spec to answer

Claude asked for three confirmations before `SPEC.md` is written. All three are
answered and verified.

### a. The CSS engine and its limits

**GTK 3's own CSS dialect, not web CSS.** There is no `var()`, no `@media`, no
`@layer`, no `calc()` on colours. Consequences that change the plan:

- A value has to be interpolated at build time or written literally. That is what
  `themes/build.mjs` already does: it substitutes palette values into one
  template.
- Colour tokens, where the sheet wants indirection, are `@define-color`. The
  stock sheet already consumes `@theme_fg_color` and `@theme_selected_bg_color`
  from the GTK theme rather than defining them. Defining Ink & Brass's own
  `@define-color` set is legal and is the closest thing this dialect has to
  variables.
- Unsupported declarations are **dropped with a warning, not an error**, and the
  widget silently falls back to the previous rule. That is exactly how every
  slider ended up invisible: the rule was absent, nothing failed, and the
  control painted itself in Adwaita's colours.
- There is no media query. Every responsive branch is app code reading the
  window's allocated width, not stylesheet work.

### b. How a setting reaches the stylesheet at runtime

Two runtime hooks already exist and are already used, so the brief's Animations
and Text size settings are plumbing, not architecture:

- `gtk-enable-animations` is a `Gtk::Settings` property and
  `src/abaddon.cpp:80` and `:287` already call
  `Gtk::Settings::get_default()->set_property(...)`. One more property call, no
  dependency, applies instantly to every widget that animates through GTK.
  CSS transitions declared in the sheet are not covered by it, so the sheet's
  transitions take a `-gtk-` toggle of their own via a class on the root window,
  which the app can add and remove at runtime.
- Text size already works: `src/abaddon.cpp:392-396` reads
  `Settings::FontScale` and writes `gtk-xft-dpi` at runtime. The brief's 90-130%
  maps onto this existing key, so Text size is a control for something already
  wired.
- Colours do **not** need to change at runtime. Theme switching already means
  "apply a different sheet", which is a reload, and `View > Reload CSS` proves a
  reload path exists.

### c. Whether the running app can produce geometry or computed style

Yes, three ways, and the first is the one the review harness will use:

- `Gtk::Widget::get_allocation()` from inside the app, printed on demand. A
  debug dump gives every pane's width, height and position for a given window
  size, which is what a responsive requirement needs as evidence.
- `PrintWindow` screenshots from outside, already proven on this machine.
- The window's own `size-allocate` signal, logged when a debug flag is set.

So an `M` (measured) requirement is producible, and a reviewer who cannot see
pixels can still read the dump.

## Layer order: decided

Claude named the trap and it is real. `apply.ps1` joins two files. The redesign
needs a third slot.

Decision: **stock, then base, then palette**, and the base is the new default for
every palette, not only Ink & Brass. The other five get the new structure with
their own colours, and the contrast tool runs across all of them. No palette is
marked legacy. This is a numbered requirement in `SPEC.md`, not an accident of
concat order.

The measure that guards it: **no colour literal may appear in the base layer.**
A brass hex typed into a base rule looks correct until True Black is applied.
The contrast tool plus a literal scan enforces it.

## Conflicts with the brief, resolved

- **Theme system.** The brief assumes themes are tokens. They are a generated
  concatenated sheet. Ink & Brass is therefore a **new palette in
  `themes\build.mjs`** plus whatever base-layer rules the direction needs, not a
  runtime token swap. True Black is the existing onyx-style palette.
- **Font.** Bundling IBM Plex Sans is a packaging change, not a CSS change.
  Phase 0 keeps the system font and the brief's fallback stack, and the bundled
  face is decided after the first visual pass proves the layout.
- **Reduce motion.** GTK3 has no reduce-motion query. "Follow system" reads the
  Windows preference via `SPI_GETCLIENTAREAANIMATION`, which needs one P/Invoke
  and no dependency.
- **Inline voice player.** No audio playback path exists anywhere in the source
  (no `Gtk::Media`, no playbin, no ffmpeg). The brief says skip it otherwise, so
  it is skipped; attachments get icon, name, size and open/download only.
- **Member panel overlay at 800px.** `Settings::ShowMemberPane` already exists
  and the pane is a real paned child, so the overlay is a layout branch, not a
  new feature.
