# Abaddon themes

Eight palettes for [Abaddon](https://github.com/uowuo/abaddon), the lightweight
Discord client, composed from a stock sheet, one structural base layer and one
generated palette. The palettes are **overrides only** — colour, shape and
spacing, never layout. Every sheet carries the same premium layer: corner radii,
hover transitions, tighter channel rows and a minimal message layout, on top of
the palette.

| Theme | Look |
| --- | --- |
| `ink.css` | Warm graphite `#0E0D0C` with a muted brass `#C9A45C` accent — Ink & Brass |
| `ink_black.css` | The same roles on true black `#000000` — Ink & Brass, True Black |
| `onyx.css` | True black `#000000` with a champagne `#E8C87A` accent — the premium sheet |
| `slate.css` | Dark graphite surfaces, violet `#8E72FF` accent |
| `abyss.css` | True black `#000000` for OLED, teal `#35D0BA` accent |
| `nord.css` | Arctic blue-grey `#2E3440`, frost-blue `#A8CEFC` accent |
| `mocha.css` | Catppuccin Mocha `#1E1E2E`, mauve `#CDA8F9` accent |
| `gruvbox.css` | Warm retro `#282828`, amber `#D79921` accent |

Every palette styles the same 221 rules, so switching between them changes the
palette and nothing else. Ink & Brass is the first palette measured against
WCAG at every text and UI boundary; it passes all 52 gated pairs, eight of them text drawn on a tinted fill.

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
1. res/css/main.css       (stock — every layout rule)
2. themes/base/base.css   (structure — no colour at all)
3. themes/<name>.css      (palette — colour only, generated)
```

The stock sheet stays first, so anything neither layer mentions behaves exactly
as upstream. Nothing is deleted, nothing is reordered. The base layer sits under
every palette, which is why it is not allowed to contain a colour literal: a
brass value in a base rule is correct under Ink & Brass and wrong the moment
True Black is applied. `themes/tests/base.test.mjs` fails the build on one.

Before writing anything it:

- resolves `-InstallDir` and refuses it if there is no `css` folder there
- finds the stock sheet at `res/css/main.css`, `css/main.css`, or `main.css`
- brace-balances all three files so a truncated download can't ship a broken sheet
- backs the stock sheet up to `css/main.stock.css` **once**

and it writes UTF-8 **without a BOM**. That last part matters: GTK's CSS parser
treats a BOM as the first selector and fails the whole sheet.

Layer markers carry the layer number and no file path, so a second install is
byte-identical to the first. An earlier version embedded the resolved stock path
and grew the sheet by two bytes per run while writing identical CSS.

## Install

```powershell
cd themes

# real install
.\apply.ps1 -Theme mocha -InstallDir "C:\Program Files\Abaddon"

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

The installer is exercised against a temp sandbox before it is pointed at
anything real:

```powershell
pwsh themes/tests/apply.test.ps1
```

84 checks. All eight palettes install with the stock sheet verbatim and first,
then the base layer, then the palette. No BOM, balanced braces, palette
appended last. The backup is taken once and a re-install does not overwrite it —
otherwise `-Revert` would restore a theme. `-Revert` comes back byte-identical
to the original. `-WhatIf` writes nothing.
An unknown theme, a folder with no `css`, a revert with no backup and a call
with neither switch are all refused. A stock sheet sitting in the install root
rather than `res\css` is still found.

## How the sheets are built

`build.mjs` holds one template, one premium layer and a palette map, and writes
one `.css` per palette. Edit a palette there, run `node themes/build.mjs`, and
every sheet is regenerated with identical coverage.

```powershell
node themes\build.mjs
node themes\tests\theme.test.mjs
node themes\tests\base.test.mjs
node themes\tests\tokens.test.mjs
```

`base.test.mjs` guards the layer that sits between the stock sheet and the
palette: ASCII, BOM-free, brace-balanced, no fixed width or height, **no
colour literal of any kind**, and no declaration that a palette later replaces.
The last one is the quiet killer: a base rule the palette also sets is silently
overwritten, so it reads as correct in the file and never reaches the screen.

`tokens.test.mjs` guards the number block at the top of `build.mjs`. GTK3 has no
`var()` and the installed sheet is concatenated text, so a value cannot be named
inside the CSS — the generator is the only place a name can live. Motion, radii,
spacing and type are consts there, interpolated into the template; the suite
fails if the number a token defines is typed literally in the property it
governs, or if a token is declared and never read. Motion comes from the brief:
100ms hover and press, 160ms selection and fades, `cubic-bezier(0.2, 0, 0, 1)`.
220ms is declared for panel and collapse and lands in step 6.

You do not need Node to *install* a theme — the generated sheets are committed.
Node is only for changing one.

To look at a theme without a Discord account, build the bundle and run the
stylebook page — it is made from the app's own style classes, so it shows what
the channel list, the member list, a message, an embed and the composer actually
draw:

```powershell
cd dist\Abaddon
run.bat --stylebook
```

## The premium layer

Colour alone still reads like a Linux app. `premium()` in `build.mjs` appends the
same block to every palette, and it is what makes the sheet look paid for:

| Layer | What it does |
| --- | --- |
| shape | 8–12 px radii on messages, embeds, reactions, buttons, entries, completers, profiles, menus; 10 px on popups |
| motion | 110–130 ms `ease-out` transitions on `background-color`, `color`, `border-color` and `box-shadow` — hover states fade instead of snapping |
| channel list | 7 px rows with 2 px inner padding, rounded selection, a 2 px accent bar instead of a 3 px slab |
| messages | 3 px/10 px padding, bold author, timestamps in `dim` at full opacity — the pair the contrast table proves is the pair the screen draws, pill reactions |
| composer | rounded textview with inner padding and an accent focus ring |
| scrollbars | 4 px rounded sliders, quiet until hovered |
| controls | switch, check and radio drawn in the palette — the client has none, so the stock sheet never styled them and they fell back to Adwaita's light drawings |
| GTK internals | menus, popovers and menubars styled by element so the context menu matches the app |

Nothing in the layer changes a size class, reorders a widget, or hides a control.
Every rule lands after the stock sheet, so a layout rule it does not mention
survives untouched. If a GTK version ignores a transition, it ignores only the
transition.

## What the test proves

`themes/tests/theme.test.mjs` reads `src/*.cpp` and collects every class the
client actually applies:

```cpp
get_style_context()->add_class("message-container");
```

93 class names, extracted at test time. Then, for each theme:

| Check | Why it matters |
| --- | --- |
| every `.class` selector exists in that set | catches an invented or renamed selector before it silently does nothing |
| every pseudo-class exists in GTK3 | an unknown one fails the **whole rule**, not just that selector |
| no attribute selectors | GTK3 does not support them |
| braces balance | a truncated sheet fails the whole file, not one rule |
| ASCII only, no BOM | GTK reads a BOM as part of the first selector |
| the palette is unique | two themes sharing colours means a copy-paste mistake |
| the committed sheet matches `build.mjs` | a hand edit cannot drift in unnoticed |

63 checks, all green. Six names are allowed through a small GTK-provided
allowlist — `titlebar`, `view`, `suggested-action`, `destructive-action`,
`vertical`, `horizontal` — because GTK applies those itself, not Abaddon.

### The focus ring that was never drawn

The premium layer originally wrote its focus states as

```css
entry:focus,
entry:focus-within {
    box-shadow: 0 0 0 2px rgba(..., 0.22);
}
```

`:focus-within` is GTK4. GTK3's selector table has `:focus`, `:hover`,
`:active`, `:checked`, `:selected`, `:backdrop`, `:disabled`, the structural
`-child` set, `:not()`, `:dir()` and `:drop()` — and nothing else. An
unsupported pseudo-class is a parse error, and the parse error takes the whole
rule with it, so `entry:focus` never applied either. The accent ring on the
composer and on entries was simply not drawn, in all six themes, with no
visible symptom other than it looking slightly flatter than intended.

`focus-within` was redundant in every one of those three rules — an entry that
contains the focus is the focused entry — so removing it lost nothing. The test
above now rejects any pseudo-class outside the GTK3 set, because the failure
mode is invisible: the sheet parses, the app starts, and the rule just never
matches anything.

## Does the theme actually win?

A stylesheet is a cascade, and a theme is appended *after* `res/css/main.css`.
Appended only wins at **equal specificity**. Where stock is more specific, the
theme rule silently does nothing — no error, no warning, just a property that
stays at the stock value.

That is invisible in the generated file, so it gets its own test:

```powershell
node themes/tests/cascade.test.mjs
```

It parses both sheets, computes specificity the way GTK does, and reports any
theme declaration that stock overrides with a rule that would apply to the same
widget. A declaration whose value already matches stock is ignored — whoever
wins, the computed value is the same — and a declaration is considered answered
if some other rule in the sheet restates it at stock's specificity or deeper.

It found one real defect. Stock scopes its scrollbar sliders:

```css
.guild-list-scroll > scrollbar slider    { min-width: 0px; min-height: 0px }
.message-input scrollbar.vertical slider { min-height: 0px }
```

Those are `(0,1,2)` and `(0,2,1)`. The theme's bare `scrollbar slider` is
`(0,0,2)`, so the guild list and the composer kept a zero-minimum slider that
collapses to a sliver — the thin 4 px slider never reached the two places a
scrollbar is actually seen. Fixed by restating the rule at the same specificity,
which is how an appended sheet wins a tie. `build.mjs` carries the comment; the
test fails if it ever stops holding.

## One thing CSS cannot do here

Status dots are not a stylesheet class. Abaddon draws them from icon assets
(`StatusIcons`), and the current source applies no `status-indicator` class at
all — so the `.status-indicator.online` rules that older themes carried never
matched anything. Those rules are gone. The unread pip on a guild *is*
stylesheet-driven (`.classic-guild-list-guild.has-unread`), and that one does
work.

## Palettes

### Slate — `slate.css`

| Role | Hex |
| --- | --- |
| Window | `#0E1014` |
| Panel / sidebar | `#12151B` |
| Raised (embeds, buttons) | `#171B23` |
| Hover | `#1D222C` |
| Border | `#666D7B` |
| Text | `#E7EAF0` |
| Body text | `#D3D8E2` |
| Muted text | `#8B94A7` |
| Tertiary text | `#7F899E` |
| Accent | `#8E72FF` |
| Accent, hover | `#987CFF` |
| Accent text on accent | `#14121A` |
| Online | `#35D0BA` |
| Idle | `#F5A524` |
| DND / error | `#FF6161` |

### Abyss — `abyss.css`

| Role | Hex |
| --- | --- |
| Window | `#000000` |
| Panel / sidebar | `#06080B` |
| Raised (embeds, buttons) | `#080B10` |
| Hover | `#0F141B` |
| Border | `#5B636F` |
| Text | `#DFE4EC` |
| Body text | `#C3CAD6` |
| Muted text | `#808A9C` |
| Tertiary text | `#768091` |
| Accent | `#35D0BA` |
| Accent, hover | `#4CE4CE` |
| Accent text on accent | `#04120F` |
| Online | `#35D0BA` |
| Idle | `#F5A524` |
| DND / error | `#FF5C5C` |

### Nord — `nord.css`

| Role | Hex |
| --- | --- |
| Window | `#2E3440` |
| Panel / sidebar | `#3B4252` |
| Raised (embeds, buttons) | `#434C5E` |
| Hover | `#4C566A` |
| Border | `#9CA7BE` |
| Text | `#ECEFF4` |
| Body text | `#DDE3EF` |
| Muted text | `#CCD9EB` |
| Tertiary text | `#BFCDE8` |
| Accent | `#A8CEFC` |
| Accent, hover | `#B8DAFC` |
| Accent text on accent | `#14121A` |
| Online | `#A3BE8C` |
| Idle | `#EBCB8B` |
| DND / error | `#F6929A` |

### Mocha — `mocha.css`

| Role | Hex |
| --- | --- |
| Window | `#1E1E2E` |
| Panel / sidebar | `#181825` |
| Raised (embeds, buttons) | `#313244` |
| Hover | `#45475A` |
| Border | `#9295AA` |
| Text | `#D0D9F7` |
| Body text | `#C5CEEA` |
| Muted text | `#BBC2DE` |
| Tertiary text | `#B1B7D0` |
| Accent | `#CDA8F9` |
| Accent, hover | `#D7B8FF` |
| Accent text on accent | `#1E1E2E` |
| Online | `#A6E3A1` |
| Idle | `#F9E2AF` |
| DND / error | `#F38BA8` |

### Gruvbox — `gruvbox.css`

| Role | Hex |
| --- | --- |
| Window | `#282828` |
| Panel / sidebar | `#1D2021` |
| Raised (embeds, buttons) | `#32302F` |
| Hover | `#3C3836` |
| Border | `#89827D` |
| Text | `#EBDBB2` |
| Body text | `#D5C4A1` |
| Muted text | `#BAAB96` |
| Tertiary text | `#AFA090` |
| Accent | `#D79921` |
| Accent, hover | `#FABD2F` |
| Accent text on accent | `#1D2021` |
| Online | `#B8BB26` |
| Idle | `#FABD2F` |
| DND / error | `#FF503B` |

### Onyx — `onyx.css`

| Role | Hex |
| --- | --- |
| Window | `#000000` |
| Panel / sidebar | `#050506` |
| Raised (embeds, buttons) | `#0B0B0D` |
| Hover | `#121216` |
| Border | `#626267` |
| Text | `#F2F2F5` |
| Body text | `#C9C9D1` |
| Muted text | `#8A8A94` |
| Tertiary text | `#7D7D87` |
| Accent | `#E8C87A` |
| Accent, hover | `#F4D794` |
| Accent text on accent | `#14100A` |
| Online | `#4ADE80` |
| Idle | `#FBBF24` |
| DND / error | `#F87171` |

### Ink & Brass — `ink.css`

| Role | Hex |
| --- | --- |
| Window | `#0E0D0C` |
| Panel / sidebar | `#131211` |
| Raised (embeds, buttons) | `#171615` |
| Hover | `#1F1D1B` |
| Border | `#7A7062` |
| Text | `#ECE7DF` |
| Body text | `#D8D2C8` |
| Muted text | `#B3ACA1` |
| Tertiary text | `#9C9386` |
| Accent | `#C9A45C` |
| Accent, hover | `#D8B672` |
| Accent text on accent | `#14100A` |
| Online | `#6FB58A` |
| Idle | `#D9A441` |
| DND / error | `#E5675B` |

### True Black — `ink_black.css`

| Role | Hex |
| --- | --- |
| Window | `#000000` |
| Panel / sidebar | `#050504` |
| Raised (embeds, buttons) | `#0B0A09` |
| Hover | `#131210` |
| Border | `#7A7062` |
| Text | `#F4EFE6` |
| Body text | `#DDD7CC` |
| Muted text | `#B6AFA3` |
| Tertiary text | `#9C9488` |
| Accent | `#C9A45C` |
| Accent, hover | `#D8B672` |
| Accent text on accent | `#14100A` |
| Online | `#6FB58A` |
| Idle | `#D9A441` |
| DND / error | `#E5675B` |

## Selectors covered

Base windows, popups and headerbars; channel list and channel browser; guild
list, folders and unread pips; messages, authors, timestamps, replies, pending
and failed text; embeds with fields and footers; attachments and reactions;
the composer, completion popup and typing indicator; profiles, notes, badges,
connections and mutual friends; mentions; dialogs, entries, buttons and the
rate-limit indicator; voice panel; drag-and-drop targets; scrollbars, tooltips,
separators and selection.

Exact list: `node themes/tests/theme.test.mjs` prints the selector count, and
`grep -o '\.[a-z-]*' themes/slate.css` is the raw set.

## Add your own

Copy a palette in `build.mjs`, rename the key, change the hexes, run
`node themes/build.mjs`. Any `*.css` in this folder is picked up by `apply.ps1`,
and the test picks it up too — so a new theme is validated the moment it exists.
