# Order 7 — the guard reads the sheet, and seven spellings it still cannot read

Reviewed at `bf7303d` (master). Branch `review/step-3b`, cut from that hash.
Working tree clean before and after every command below. No app source touched.

Scope: re-decide `REQ-PAINT-1`, confirm the other four, attack the new guard with
the eight inputs named in the order, re-check `run-all`'s tally fix, and read
`src/components/channellist/cellrendererchannels.cpp` for step 3.

## Gates at `bf7303d`

| Gate | Result |
| --- | --- |
| `node themes/tests/tokens.test.mjs` | `checks: 49   failures: 0`, exit 0 |
| `node .redesign/tools/contrast.mjs` | `8 themes, 416 gated pairs, 0 failed`, exit 0 |
| `pwsh tests/run-all.ps1` | 14 suites, 13 green, `bundle closure` RED exit 1, exit 1 |
| `pwsh .redesign/check-settings.ps1` | exit 1, `FAIL .../build-standalone/abaddon.exe does not exist` |

`patches` is green in this runner now (it was 126 at `8d3c231`); `bundle closure`
is still red for the host reason (no `bash.exe`). The guard reports
`176 label-on-wash relations measured across 8 sheets`, which matches the count
in the order.

## Verdicts

| Requirement | Verdict | Decided by |
| --- | --- | --- |
| `REQ-A11Y-1` focus ring | **pass** | `contrast.mjs`, `accent ring on ...` rows 4.53–10.88, worst is nord on `hover` |
| `REQ-TOKENS-1a` ink now | **pass** | `--theme ink` 52/52, exit 0 |
| `REQ-TOKENS-1b` all eight | **pass** | `8 themes, 416 gated pairs, 0 failed`, exit 0 |
| `REQ-SET-1` settings survive | **unverified** | `check-settings.ps1` exits 1 before its state loop; no exe on this machine |
| `REQ-PAINT-1` no compositing | **fail** | see F-01 |

### Why `REQ-PAINT-1` is a fail

The requirement is about what the screen draws: "no text colour is layered as a
tint over a surface, so the ratio the contrast table reports is the ratio the
screen draws." The sheet is clean — zero `opacity:` declarations in the eight
`.css` files, and the 176 relations pass. But the channel list is not drawn from
the sheet's colour:

`src/components/channellist/cellrendererchannels.cpp:481-483`

```cpp
auto color = widget.get_style_context()->get_color(Gtk::STATE_FLAG_NORMAL);
if (property_nsfw()) color = nsfw_color;
if (is_muted) color.set_alpha(0.6);
```

A channel whose notifications are muted is painted at 60% alpha. The table scores
that row as `muted on panel` (4.66–7.87) or `body on panel` (3.97–5.41), at full
alpha. The screen draws:

| | ink | slate | nord | abyss | gruvbox | mocha | onyx | ink_black |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `muted@0.6` on `panel` | 3.70 | 2.95 | 3.67 | 2.71 | 3.51 | **4.38** | 2.75 | 3.84 |
| `body@0.6` on `panel` | 5.10 | 5.28 | **3.97** | 4.78 | **4.31** | 4.80 | 4.84 | 5.41 |

All eight sheets are under the promise, and all eight are under 4.5 for the
`muted` row colour; two are under it for `body`. There is one more layer to the
same defect: `get_color(Gtk::STATE_FLAG_NORMAL)` is asked of the **treeview**, not
the row, so the colour it returns is the inherited one from
`.channel-browser-pane { color: ${p.body} }` (`themes/build.mjs:314`) and not the
`.channel-list row { color: ${p.muted} }` the sheet sets for the row
(`themes/build.mjs:275`). This is the exact defect the requirement exists for,
arriving through C++ rather than a selector, and no gate sees it because every
gate reads `.css`.

`REQ-PAINT-1` fails at `bf7303d`, with F-01 as the reason.

## The attacks

Planted in the generator, regenerated with `node themes/build.mjs`, suite run on
the regenerated sheets. Working copy `/tmp/o7` from `git archive bf7303d`.

| # | Input | Result | Ships? |
| --- | --- | --- | --- |
| A | `@define-color wash rgba(accent, 0.90)` + `background-color: @wash`, label `onAccent` | `49/0` GREEN | yes, `background-color: @wash` |
| B | `opacity: 0.45` on a rule with `color: dim`, no wash | `49/0` GREEN | yes, `opacity: 0.45` |
| C | `background-color` tint 0.14 + `background-image: linear-gradient(<same tint> 0.14)` | `49/0` GREEN | yes, both |
| D | `rgba(201, 164, 92 , 0.90 )` — space before the comma | `49/0` GREEN | yes |
| E | `background: rgba(accent, 0.90)` shorthand, no `-color` | `49/1` RED, label on tinted fill | caught |
| F | `rgba(201, 164, 92, 90%)` — percentage alpha | `49/0` GREEN | yes |
| G | `background: rgba(accent, 0.90) no-repeat center center` — four values | `49/1` RED | caught |
| H | `background-color: alpha(#c9a45c, 0.90)`, label `text` | `49/0` GREEN | yes |
| I | `@define-color wash90 rgba(accent, 0.90)` + label `text` | `49/0` GREEN | yes |
| J | duplicate `.plant-x`: `color` first, tint 0.14 second | `49/1` RED | caught |
| K | duplicate `.plant-x`: `color: text` first, opaque `background-color: dnd` second | `49/0` GREEN | yes |
| L | `background-color: darkslategray`, label `dim` | `49/0` GREEN | yes |

Caught: `background` shorthand, the four-value shorthand, a label paired with a
tint in a later duplicate rule (the guard collects tints per selector, so the
cascade direction it does not model does not matter here).

Not caught: `@define-color`, `alpha()`, `opacity`, percentage alpha, whitespace
before the comma, a named colour, and a label over a solid fill that is not one
of the four table surfaces.

`alpha()` is not a hypothetical dialect. The stock sheet this app already loads
uses it: `res/css/main.css:122` `background-color: alpha(@theme_selected_bg_color, 0.5);`.
`@define-color` is the documented GTK3 way to name a colour. Both are legal in
the file the guard reads, and both are invisible to it.

`run-all`'s fix holds for the case it names. `tests/launcher.test.ps1` replaced by
`Write-Host "checks: 5   failures: 3"; exit 0`:

```
== launcher
  checks: 5   failures: 3
  the suite reported 3 failures but exited 0
```

Restored byte for byte (`diff -q` → identical). Not a finding, but noted: the
guard reads `$tally[$tally.Count - 1]`, so a suite that prints its real red tally
and then any later green tally is green (reproduced with a two-line script).

## Findings

### F-01  blocker  `REQ-PAINT-1`  nothing measures a text colour composited in C++

**Evidence.** `src/components/channellist/cellrendererchannels.cpp:483`
`if (is_muted) color.set_alpha(0.6);` — the muted channel row. Measured by
blending the palette roles over `panel`: `muted@0.6` = 2.71 (abyss) to 4.38
(mocha), `body@0.6` = 3.97 (nord) to 5.41 (ink_black). The sheet's own pair for
that row, `muted on panel`, is 5.76 (abyss) to 9.94 (mocha) at full alpha, and the
table scores it that way (`node .redesign/tools/contrast.mjs`). Command: the blend
above is the arithmetic in `contrast.mjs:278-289`, applied to the palette roles.

**Fix.** Delete the `set_alpha(0.6)` and paint a palette role that is gated for
the row, or add a gated `dimmed` role per palette and use it; the `muted` role at
0.6 is under 4.5 in all eight sheets, so no alpha value fixes this.

### F-02  blocker  `REQ-PAINT-1`  the wash reader is one regex, and the dialect has more than one spelling

**Evidence.** Plants A, H, I: a 90% accent wash written as `@define-color` +
`background-color: @wash`, or as `alpha(#c9a45c, 0.90)`, ships with `checks: 49
failures: 0`. `text` on that wash is 1.63 (nord) to 3.39 (slate); the same pair
through `rgba()` fails the guard. The stock sheet proves the spelling is live:
`res/css/main.css:122` uses `alpha(@theme_selected_bg_color, 0.5)`.
`themes/tests/tokens.test.mjs:293` is the whole colour vocabulary:
`/rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\s*\)/`.

**Fix.** Resolve `@name` definitions and `alpha(<colour>, <f>)` before matching, or
make the check fail on any `background*` value containing `@` or `alpha(` that the
reader cannot resolve — an unreadable wash should be red, not skipped.

### F-03  major  `REQ-PAINT-1`  `opacity` has no instrument at all

**Evidence.** Plant B: `.plant-x { color: dim; opacity: 0.45 }` → `49/0`, and the
line ships into `ink.css`. `dim@0.45` over `panel` = 1.83 (onyx) to 2.83 (mocha).
`grep -c opacity themes/tests/tokens.test.mjs` → `0`. The requirement's first
clause ("no selector that paints text applies `opacity` below 1") is decided only
by the manual grep named in `SPEC.md:135`, and the guard that replaced the walker
never replaced it.

**Fix.** Add the check the requirement's decide-by already describes: any rule
that declares `color` with `opacity` under 1 fails, and any rule with `opacity`
whose selector is an ancestor of a label rule fails.

### F-04  major  `REQ-PAINT-1`  a label is only paired with a translucent fill, never with a solid one

**Evidence.** Plant K: `.plant-x { color: text; background-color: dnd }` → `49/0`.
`text on dnd` is 1.65 (mocha) to 2.85 (ink_black) and the table has no such pair
(`.redesign/tools/contrast.mjs:294-341` gates text on `bg/panel/raised/hover`
only, plus the washes and the explicit pairs). Plants C and L are the same hole: two stacked tints are measured one at a
time against the pair's surface, and a named-colour fill is not measured at all.
The pairing loop in `themes/tests/tokens.test.mjs:322-390` only runs when
`backgroundsOf(rule)` found a tint.

**Fix.** For every rule that declares `color`, also test its own solid
`background-color` against the table and fail if the fill role has no gated pair,
so a new filled surface cannot be introduced without a number.

### F-05  major  step 3  the hand-drawn icons take their colour from three sources the sheet does not own

**Evidence.** Reading `cellrendererchannels.cpp` against the sheet, the row's
colour and the mark's colour come from different places:

- `:17` and `:51` — the unread bar and the chevron fall back to
  `get_style_context()->get_background_color(Gtk::STATE_FLAG_SELECTED)`. In our
  sheet that is `themes/build.mjs:296` `background-color: ${tint(p.accent, "0.14")}`,
  a 14% wash. `:19` and `:53` paint it with `cr->set_source_rgb(...)`, which drops
  the alpha, so the bar and the chevron are drawn in **full accent** where the
  sheet says 14%: 4.40 (slate) to 10.00 (onyx) against the wash on the row they
  mark, and not the colour the sheet names. The same two lines also drop a user's
  alpha on `unreadcolor` / `expandercolor`, whose defaults are `rgba(...,0)`
  (`src/settings.cpp:180, 184`) — a colour with 0 alpha is the "unset" signal, so
  any value a user picks is painted opaque however transparent they meant it.
- `:481` — the label comes from `get_color(Gtk::STATE_FLAG_NORMAL)` on the
  treeview, not the row, so the row's own colours never reach it: not `muted`
  (`build.mjs:275`), not `text` on hover (`:281`), and not `accentSoft` on
  `:selected` (`:298`). Every channel label is drawn in the pane's `body`. A mark
  drawn from the row's stylesheet and a label drawn from the treeview's will not
  be the same colour.
- `:15`, `:479`, `:856-857` — `static const auto` reads the settings once per
  process; changing `unreadcolor`, `expandercolor` or `nsfwchannelcolor` does not
  repaint until restart.
- `:600` — the voice/stage glyph is a Pango emoji painted
  `set_source_rgba(1.0, 1.0, 1.0, 1.0)`: a hard-coded white, no palette behind it.
- `src/settings.cpp:181` — `nsfwchannelcolor` defaults to `#970d0d`, a literal
  that is not a role in any of the eight palettes; on `panel` it is 1.14 (nord) to
  2.31 (ink_black).

So an icon redrawn "to match the row" will disagree with the row's own text on
every muted, selected and NSFW row, and the disagreement cannot be fixed in CSS
because CSS never reaches these paths.

**Fix.** Draw the bar, chevron and glyph from a role looked up by name (or from
`get_color` of the same state the label uses), use `set_source_rgba` so the sheet's
alpha survives, and replace the NSFW literal and the hard-coded white with palette
roles that `contrast.mjs` gates.

## What the step-3 gate needs, before the code

- **One icon family.** Text channels get `"#" + name` as markup
  (`channellisttree.cpp:525, 558, 974, 1007`), voice gets an emoji glyph
  (`cellrendererchannels.cpp:222, 224`), threads get `"- "` (`:611`), and NSFW is a
  colour on the text, not an icon. Four families in one list. The gate cannot pass
  until all four draw from one source.
- **Unread by weight plus a dot.** Weight is currently read from the name string
  (`<b>` is only used for guilds, `channellisttree.cpp:572, 908`); there is no
  unread weight on a channel. The dot is a 3px vertical bar (`:22-24`) for the
  non-classic list and a `radial-gradient` for the classic one
  (`build.mjs:332-333`). "Unread survives animations-off" is safe: the bar is
  immediate-mode Cairo and has no animation to lose.
- **Hidden channels dimmed.** Do not copy `set_alpha(0.6)` — F-01 is the number.

## What is still not decided

- `REQ-SET-1` — `check-settings.ps1` exits 1 at the missing exe
  (`build-standalone/abaddon.exe`). Needs the Windows build; nothing on a Linux
  runner can move this.
- The four `.css`-invisible paints above are now the largest unmeasured surface in
  the app. F-01, F-04 and F-05 are one class: a colour reaches the screen from
  C++, and every gate reads sheets.
- `bundle closure` is red for the host reason only; I could not verify it here.
- I did not view the app. Nothing in this review is a visual claim.
