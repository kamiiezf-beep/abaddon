# Abaddon themes

Two themes for [Abaddon](https://github.com/uowuo/abaddon), the lightweight
Discord client. Both are **overrides only** — they change colour, never layout.

| Theme | Look |
| --- | --- |
| `slate.css` | Dark graphite surfaces, violet `#7C5CFF` accent, teal online dots |
| `abyss.css` | True black `#000000` for OLED, teal `#35D0BA` accent, tighter radii |

---

## How a theme is loaded

Abaddon does not have a theme folder. It reads exactly **one** stylesheet:

```cpp
// src/settings.cpp
AddSetting("gui", "css", "main.css"s, &Settings::MainCSS);
```

resolved against the program folder:

```cpp
// src/abaddon.cpp
const static auto path = Platform::FindResourceFolder() + "/css";   // "."
```

So the stylesheet is `./css/main.css`, relative to wherever `abaddon.exe` lives,
and `gui.css` in `abaddon.ini` can point at a different file name. There is also a
file monitor on that path — `AttachCSSMonitor()` — so saving it hot-reloads the
client without a restart.

That means a theme cannot be a separate file. It has to **become** `css/main.css`.

## How the installer composes it

`apply.ps1` concatenates, in this order:

```
1. res/css/main.css   (stock — every layout rule)
2. theme file         (overrides — colour only)
```

The stock sheet stays first, so anything the theme doesn't mention behaves
exactly as upstream. Nothing is deleted, nothing is reordered.

Before writing anything it:

- resolves `-InstallDir` and refuses it if there is no `css` folder there
- finds the stock sheet at `res/css/main.css`, `css/main.css`, or `main.css`
- brace-balances both files so a truncated download can't ship a broken sheet
- backs the stock sheet up to `css/main.stock.css` **once**

and it writes UTF-8 **without a BOM**. That last part matters: GTK's CSS parser
treats a BOM as the first selector and fails the whole sheet.

## Install

```powershell
cd themes

# real install
.\apply.ps1 -Theme slate -InstallDir "C:\Program Files\Abaddon"

# see what it would do first
.\apply.ps1 -Theme abyss -InstallDir "C:\Program Files\Abaddon" -WhatIf

# back to stock
.\apply.ps1 -Revert -InstallDir "C:\Program Files\Abaddon"
```

`-InstallDir` is the folder holding `abaddon.exe` — the one with `css\` in it.
Defaults to the current folder. Bad theme name prints the available list instead
of doing anything.

If the window does not repaint within a second or two, **View → Reload CSS** or
restart. The monitor watches the file, not the folder.

## Palettes

### Slate

| Role | Hex |
| --- | --- |
| Window | `#0E1014` |
| Panel / sidebar | `#12151B` |
| Raised (embeds, buttons) | `#171B23` |
| Hover | `#1D222C` |
| Border | `#262C38` |
| Text | `#E7EAF0` |
| Muted text | `#8790A3` |
| Accent | `#7C5CFF` |
| Accent (hover) | `#8B6DFF` |
| Online dot | `#35D0BA` |
| Idle dot | `#F5A524` |
| DND / error | `#FF6161` |

### Abyss

| Role | Hex |
| --- | --- |
| Window | `#000000` |
| Panel / sidebar | `#06080B` |
| Raised | `#080B10` |
| Hover | `#0F141B` |
| Border | `#1B212B` |
| Text | `#DFE4EC` |
| Muted text | `#7C8698` |
| Accent | `#35D0BA` |
| Accent text on accent | `#04120F` |
| Online dot | `#35D0BA` |
| Idle dot | `#F5A524` |
| DND / error | `#FF5C5C` |

## Selectors covered

Every selector below exists in upstream `res/css/main.css` or in the README's
selector table — nothing is invented:

`app-window`, `app-popup`, `headerbar`, `titlebar`, `channel-list`,
`guild-list-scroll`, `classic-guild-list`, `classic-guild-list-guild.has-unread`,
`classic-guild-list-folder.has-unread`, `messages`, `message-container`,
`message-container-author`, `message-container-timestamp`,
`message-container-extra`, `message-text` (+ `.pending`, `.failed`),
`message-reply`, `embed`, `embed-author`, `embed-title`, `embed-description`,
`embed-footer`, `message-attachment-box`, `reaction-box` (+ `.reacted`),
`message-input` (+ `.replying`), `completer`, `completer-entry`,
`status-indicator` (+ `.online`, `.idle`, `.dnd`, `.offline`),
`profile-main-container`, `profile-username`, `profile-username-nondisplay`,
`profile-notes-label`, `profile-connections`, `profile-connection`,
`classic-mention-overlay`, `dialog`, `dialog-vbox`, `entry`, `spinbutton`,
`combobox`, `dropdown`, `button` (+ `.suggested-action`, `.destructive-action`),
`scrollbar`, `tooltip`, `separator`, `selection`.

Note the stock status-dot rules use `.status-indicator.dnd` etc. **without** a
space — both themes keep that exact form so specificity ties resolve the same
way upstream does.

## What was actually run

Against a fake install folder (`css\` + `res\css\main.css` copied from upstream):

| Check | Result |
| --- | --- |
| `apply.ps1 -Theme slate` | 10,046 B combined, 0 non-ASCII, stock rule `.message-attachment-box {` still present, `#7c5cff` present |
| `apply.ps1 -Theme abyss` | 8,676 B combined, 0 non-ASCII, `#35d0ba` present, stock rule still present |
| `apply.ps1 -Revert` | back to 3,358 B — byte-identical to the stock sheet |
| `apply.ps1 -Theme nope` | exits with `available: abyss, slate`, writes nothing |
| brace balance | both themes and the stock sheet pass before any write |
| encoding | UTF-8, no BOM, verified by reading the first three bytes (`47,42,32`) |

Not run: Abaddon itself. GTK3 + C++ does not build in this environment, so these
are syntax- and install-tested only. The selectors are upstream's own, which is
the part that would otherwise be a guess.

## Add your own

Copy `slate.css`, rename it `mytheme.css`, change the hex values, then
`.\apply.ps1 -Theme mytheme -InstallDir <dir>`. Any `*.css` in this folder is
picked up by the name check, and the brace validator runs on it automatically.
Keep it to colour and spacing — the stock sheet owns layout.
