# Progress

One line per step, then the evidence, then the review outcome.

## State

Step 0.5 (thin slice) is pushed at `e7e2502` and reviewed by FreeBuff (Order 3:
three requirements pass, `REQ-PAINT-1` fails, eight findings). Step 1 is pushed at
`d398231`. Step 1.5 (contrast debt across the six old palettes) is pushed at `06ec9f0`:
all eight palettes pass the full table, `REQ-TOKENS-1b` passes, and all eight
findings from Order 3 are fixed. Step 2 (motion plumbing) is pushed at
`8a0dc14`: `REQ-SET-1` passes on the built client, three states plus two
explicit-key wins, nothing rewritten. What step 2 has not proven is what Off
looks like on screen and the 60-second idle CPU gate; both need the live
client and the machine was in use. Step 3 is next.

## Requirement counts

| Class | Count | Which |
| --- | --- | --- |
| S | 4 | LAYER-1, TOKENS-2, STATES-1, EVIDENCE-1 |
| X | 6 | LAYER-2, TOKENS-1a, TOKENS-1b, PAINT-1, A11Y-1, SET-1 |
| M | 5 | SHEET-1, A11Y-2, A11Y-3, STATES-2, LAYOUT-1 |
| R | 0 | three residual shares ride inside TOKENS-2, A11Y-2, STATES-2 |

The slice is mostly S and X by design. The five M requirements are the ones
FreeBuff's review said a windowless reviewer cannot judge but a data file can,
which is exactly what an M class is for.

## Log

### 2026-12-10 - phase 0 opens

- `BRIEF.md` is Claude's redesign brief, copied verbatim into the repo so every
  agent reads the same intent.
- `FINDINGS.md` is the discovery note: CMake + gtkmm3, the two-layer sheet, the
  settings keys that already exist, the test suites and what they actually prove.
- `PLAN.md` is Claude's division of labour with the step list.
- `RULES.md` binds all three agents.

Nothing in app source has changed yet.

### 2026-12-10 - Claude answers the three spec questions

Claude was asked three things before `SPEC.md` was written. All three are now
answered in `FINDINGS.md` with file and line references:

- The CSS dialect is GTK 3's, so no `var()`, no `@media`, no `@layer`, and an
  unsupported declaration is dropped with a warning rather than an error. This
  is the mechanism behind the invisible-slider defect and it is why REQ-SHEET-1
  exists.
- Both runtime hooks the brief needs already exist and are already used:
  `gtk-enable-animations` is a `Gtk::Settings` property and `abaddon.cpp:80,287`
  already writes settings through it; `abaddon.cpp:392-396` already turns
  `Settings::FontScale` into `gtk-xft-dpi` live. So Animations and Text size are
  plumbing, not architecture.
- Geometry is producible from inside the app via `get_allocation()`, so an `M`
  requirement has a real source.

Claude's layer-order warning is accepted and decided: stock, then base, then
palette, base applies to every palette, and no colour literal may appear in the
base layer. `REQ-LAYER-1` and `REQ-LAYER-2` exist because of it.

Claude's step order replaced the original: motion plumbing and base values move
ahead of component work, responsive verification splits out of responsive
layout, and a thin slice runs first.

### 2026-12-10 - QA tools merged and independently re-run

FreeBuff's `c596179` merged at `c21c598`. Read in full before merging; every
claim in `.redesign/tools/README.md` was re-run on the merged tree rather than
taken on trust.

Verified:

- `node .redesign/tools/contrast.mjs` -> `6 themes, 252 gated pairs, 86 failed`,
  exit 1. Per theme: slate 16, abyss 10, nord 26, mocha 11, gruvbox 13, onyx 10.
- `node .redesign/tools/contrast.mjs --theme onyx` -> `42 gated pairs, 10 failed`,
  exit 1. Gated pair count matches the arithmetic in the README (20 + 10 + 2 + 8
  + 2 = 42).
- `--theme nope` -> lists the real palettes, exit 2.
- `node .redesign/tools/fixtures.mjs` -> 11 files, 170,385 bytes, exit 0. Second
  run produced identical sha256 per file and `git status` stayed empty.
- Fixture encoding survived the round trip: CJK `星屑を数える見習い書記官` (12
  characters), RTL `ليلة الصقيع الطويلة`, emoji `🧑🏽‍🚀🌙🧭`. Every file parses and
  carries `fictional: true`, `seed`, `generated_by`.
- `tests\run-all.ps1` -> twelve suites green, exit 0. App source untouched by
  the branch, as ordered.

What the tool proved is the actual finding of the day: **86 of 252 gated pairs
fail across the six palettes, and the tool is the thing that found it.** `dim`
fails text on every surface in every theme (onyx 2.85 on `bg`). Onyx `border` is
1.12-1.26, which is a boundary nobody can see. The scroll thumb is 1.30. Slate's
accent fails 4.5 on all four surfaces. This is not a redesign problem, it is a
pre-existing readability problem the redesign now has numbers for, and it lands
before any palette ships.

FreeBuff's note that `themes/build.mjs` has no `danger`/`success` role is
correct and is handled by scoring `danger` through `dnd` and `success` through
`online`, with the alias printed in the table so nothing is hidden. The spec
should name the roles the palette actually carries rather than invent two.

Accepted as-is: no findings that need a rework. The `channel-200` description
says "one attachment band" where the generator places one every 53rd message;
minor wording, not a correctness issue.

### 2026-12-10 - thin slice: three layers, one new palette, one paint fix

Step 0.5 is the slice. It is small on purpose: it exists to prove the layer
order, the colour indirection, the evidence format and the verdict flow on a
change whose correctness is not in doubt.

What changed:

- `themes/base/base.css` is new. Layer two of three, three structural rules,
  **zero colour literals**. It loads under every palette, so a brass value in it
  would be right for Ink & Brass and wrong for True Black.
- `themes/build.mjs` gains the `ink` palette: warm graphite `#0e0d0c`, brass
  `#c9a45c`, `dim` and `scroll` and `border` lifted until the tool passes.
- `themes/apply.ps1` writes stock, then base, then palette, and its layer markers
  no longer embed the resolved stock path - that path made a second install two
  bytes longer than the first while writing identical CSS.
- `themes/tests/base.test.mjs` is new and is suite thirteen: ASCII, BOM-free,
  brace-balanced, no fixed width or height, no colour literal, and apply.ps1 lays
  the layers out in order.
- `tests/packaging.test.mjs` no longer pins "six themes". It reads the palette
  list out of the generator and asserts the sheets and the map agree, which is
  the invariant that was always meant.

FreeBuff's F-05 fixed in the same commit, because it was a real readability bug
and not a spec problem: `.message-container-timestamp` was `dim` at
`opacity: 0.55`, which is 2.85:1 on paper and 1.58:1 as drawn. Same class of
defect on `.message-reply` (muted at 0.85) and `.message-text.pending` (body at
45% alpha). All three now carry a scored role at full opacity.

Evidence at this commit:

- `node .redesign/tools/contrast.mjs --theme ink` -> `42 gated pairs, 0 failed`,
  exit 0. Ink is the first palette in the repo to pass all 42.
- `node themes/build.mjs` -> seven sheets, 219 rules each. Regeneration leaves
  `git status` clean.
- Sandbox apply of `ink`: stock at char 33, base at 3447, palette at 5084, sheet
  43,377 bytes; second install byte-identical; `-Revert` byte-identical to stock.
- `tests\run-all.ps1` -> thirteen suites green, exit 0.

FreeBuff's review `fcbc444` merged at `a0d2f83`. Ten findings, three blockers.
How each was handled:

| Finding | Verdict | What happened |
| --- | --- | --- |
| F-01 no state requirements | fixed | `REQ-STATES-1` [S] and `REQ-STATES-2` [M]; step 3.5 owns them |
| F-02 slice decided by tools that do not exist | fixed | `REQ-LAYER-1` is decided by `apply.test.ps1`, `REQ-LAYER-2` by `base.test.mjs`; both exist and run |
| F-03 REQ-TOKENS-1 cannot pass at step 1 | fixed | split into 1a (ink now) and 1b (all palettes, new step 1.5) |
| F-04 REQ-TOKENS-2 infeasible as worded | fixed | rewritten against the generator; the `const` block lands in step 1 |
| F-05 opacity defeats the contrast certificate | fixed | timestamp, reply and pending text no longer composite; `REQ-PAINT-1` added |
| F-06 REQ-SHEET-1 mislabelled X | fixed | relabelled M, the capture command is named |
| F-07 no keyboard requirements | fixed | `REQ-A11Y-1` [X], `REQ-A11Y-2` [M], `REQ-A11Y-3` [M] |
| F-08 no settings migration requirement | fixed | `REQ-SET-1` [X], with the three ini states |
| F-09 responsive missing, gate depends on a later step | fixed | `REQ-LAYOUT-1` [M] with the 520x400 minimum; "no overlap" gate moved to step 7 |
| F-10 four gates with no instrument and no number | fixed | thresholds written into PLAN.md, evidence schema table added, `REQ-EVIDENCE-1` |

No finding was rejected. F-05 is the one that changed app-visible behaviour.


### 2026-12-10 - step 1: the numbers get names, and True Black

Three things, one commit.

**The shared-number block.** `themes/build.mjs` opens with `motion`, `radius`,
`space` and `type` now - twenty values that were typed into the template as
many as seventeen times each, interpolated by name instead. 117 declarations and
20 transition durations were rewritten by a script rather than by hand, which
matters: the previous `transition-duration` values were 110, 120, 130 and 140ms,
four numbers doing two jobs. They map to the brief's tokens, 100ms for hover and
press and 160ms for selection and fades, so the 10-40ms drift that nobody could
see and nobody had decided on is gone.

Two rules had a duration and no timing function at all - `switch slider` and
`radiobutton radio` - which meant GTK's default `ease`, a curve nobody chose.
Both carry `cubic-bezier(0.2, 0, 0, 1)` now and the token suite fails if a block
ever sets one without the other.

`themes/tests/tokens.test.mjs` is suite fourteen. It fails when a token is
declared twice, declared and never read (except an explicit reserved list),
typed literally in the property it governs, or animated without a curve.

**True Black.** `ink_black` - the key is an identifier because the contrast tool
lifts the palette map with a bare-identifier scanner - passes 42/42 on the first
run. Same hues as Ink & Brass, surfaces at zero, separators lifted because a
1.6:1 edge on pure black is not an edge. The brief asked for it as a token
override and that is what it is: no second design, one palette map entry.

**The window floor.** `src/windows/mainwindow.cpp` gains `k_min_width = 520` and
`k_min_height = 400` in content pixels and a `set_size_request`. `REQ-LAYOUT-1`
had a number in the spec and nothing in the code; the number is in the code now,
in one place, and step 7's geometry dump reads it.

**The base layer lost a rule.** Its `.message-container` padding was dead on
arrival: the palette sets the same property on the same selector and is loaded
after it. A base rule that a palette replaces is invisible - correct in the file,
never on screen - so `base.test.mjs` now parses every sheet and fails on any
`(selector, property)` pair that exists in both layers. That check would have
caught it the day it was written.

### Evidence

- `node themes/tests/tokens.test.mjs` at this commit: `20 tokens across 4
  blocks`, `20 animated blocks all carry a timing function`, 36 checks, exit 0.
- `node .redesign/tools/contrast.mjs --theme ink` -> 42 gated pairs, 0 failed,
  exit 0. `--theme ink_black` -> 42, 0 failed, exit 0.
- `node .redesign/tools/contrast.mjs` (all) -> `8 themes, 336 gated pairs, 86
  failed`, exit 1. Both new palettes pass; all 86 are in the six pre-existing
  sheets. That is step 1.5, and it is the only thing left between here and
  `REQ-TOKENS-1b`.
- `node themes/tests/base.test.mjs` -> 9 checks, exit 0, including the new
  overwritten-declaration scan.
- `node themes/tests/theme.test.mjs` -> 192 checks, exit 0; regeneration leaves
  `git status` clean.
- `themes/tests/apply.test.ps1` -> 84 checks, exit 0, eight palettes.
- `ninja -C build-standalone` -> `mainwindow.cpp` compiles, `abaddon.exe` links.
- `tests\run-all.ps1` -> fourteen suites green, exit 0.

`themes/*.css` other than the durations changed by exactly one line: channel
rows went from a 7px radius to the 6px token, which is the brief's 4-6px range.
Everything else in the sheets is byte-identical, which is what a pure extraction
should look like.

### 2026-12-10 - step 1.5: the old palettes had never passed their own gates

Eighty-six failing pairs across six palettes, all pre-existing. The count was
never the interesting number; the shape was. Three kinds of debt, and they wanted
three different answers.

**At source, 60 pairs: `border` and `scroll`.** Both were gated on all four
surfaces including `hover`, and both were picked as hairlines back when nothing
gated a hairline. Onyx's control edge was `#1e1e22` - 1.16:1 on its own fill,
which is not an edge, it is a rumour. These were lifted, not re-gated. A gate
that moves to meet the value is not a gate.

**At source, 20 pairs: `dim`, `muted`, `accent`, `dnd`.** Tertiary text under
4.5. The brief's own instruction for a failing tier is to lift it, and that is
what happened: every one of these is a lightness move in OKLCH with hue and
chroma preserved, so the palette is recognisably itself and only the tier moved.

**A consequence, not a debt: `onAccent` on two palettes.** Lifting slate's accent
to `#8e72ff` and nord's to `#a8cefc` put both in a mid-lightness band where
nothing clears 4.5 from both sides - white is too light for the fill, and the
near-black that fits `accent` stops fitting `accentHover` once hover lifts above
it. Both palettes carry a near-black label now (`#14121a`). It looks different
from the old white-on-violet, which is the truthful part: `#14121a` on `#8e72ff`
is the only pairing that passes, and the label was always going to have to change
once the accent became readable as text.

Onyx and gruvbox `onAccent` did not move - they were already near-black, and
near-black still passes now that their accents climbed.

**The hierarchy trap.** Lifting each role to its own gate independently left
slate's `dim` brighter than its `muted` and `accentSoft` below `accentHover`,
which is two names for one tier. Ordering can only be restored by lifting the
brighter side: lowering the dimmer one puts it back under the gate, and a palette
that passes on paper and reads wrong on screen is worse than one that fails and
is honest about it. `text > body > muted > dim` and `accent < accentHover <
accentSoft` and `scroll < scrollHover` now hold by construction, 0.035 apart in
OKLCH lightness.

**Method.** A solver, not taste: `.redesign/tools/contrast.mjs` gates 42 pairs and
a one-off script walked each failing role up in 0.005 lightness steps until it
cleared its gate with a 0.03 margin. Proposals only - the values were applied by
a second script that fails on any line it cannot find. Nothing was chosen by eye.
The solver lives in the temp directory, not the repo, because it is a one-time
debt payment and not a tool the pipeline needs again; when a palette is added
later, `contrast.mjs` is the instrument that says whether it is done.

### Evidence

- Before, at `d398231`: `node .redesign/tools/contrast.mjs` -> `8 themes, 336
  gated pairs, 86 failed`, exit 1. Per palette: slate 16, abyss 10, nord 26,
  mocha 11, gruvbox 13, onyx 10, ink 0, ink_black 0.
- After: `8 themes, 336 gated pairs, 0 failed`, exit 0.
- Worst text pair per palette after the lift, which is the number that matters
  more than a pass count: slate 4.53 (`dim` on `hover`), abyss 4.64, nord 4.53
  (`accent` on `hover`), mocha 4.58, gruvbox 4.56, onyx 4.59, ink 5.55,
  ink_black 6.25. Every palette clears 4.5 on its worst pair, which means no
  palette is passing on rounding.
- `themes/tests/theme.test.mjs` -> 192 checks, exit 0; regeneration leaves
  `git status` clean.
- `themes/tests/apply.test.ps1` -> 84 checks, exit 0.
- `tests\run-all.ps1` -> fourteen suites green, exit 0.

### What moved, per palette

Only failing roles moved; every other value is byte-identical.

| Palette | `border` | `scroll` | `dim` | `muted` | `accent` | other |
| --- | --- | --- | --- | --- | --- | --- |
| slate | `#262c38` -> `#666d7b` | `#2b3341` -> `#5b6473` | `#5b6478` -> `#7f899e` | `#8790a3` -> `#8b94a7` | `#7c5cff` -> `#8e72ff` | `accentHover`, `scrollHover`, `onAccent` |
| abyss | `#1b212b` -> `#5b636f` | `#1f2733` -> `#555e6c` | `#4d5666` -> `#768091` | `#7c8698` -> `#808a9c` | unchanged | `scrollHover` |
| nord | `#4c566a` -> `#9ca7be` | `#4c566a` -> `#848fa5` | `#7b88a1` -> `#bfcde8` | `#9aa7b8` -> `#ccd9eb` | `#5e81ac` -> `#a8cefc` | `body`, `dnd`, `accentSoft`, `scrollHover`, `onAccent` |
| mocha | `#45475a` -> `#9295aa` | `#585b70` -> `#66697f` | `#7f849c` -> `#b1b7d0` | `#a6adc8` -> `#bbc2de` | `#cba6f7` -> `#cda8f9` | `text`, `body`, `accentSoft`, `scrollHover` |
| gruvbox | `#504945` -> `#89827d` | `#504945` -> `#78706c` | `#928374` -> `#afa090` | `#a89984` -> `#baab96` | unchanged | `dnd`, `accentSoft`, `scrollHover` |
| onyx | `#1e1e22` -> `#626267` | `#232329` -> `#5c5c63` | `#55555e` -> `#7d7d87` | unchanged | unchanged | `accentSoft`, `scrollHover` |

Nord is the loudest because nord's surfaces are light: everything drawn on them
had to come up to meet them, including `text`, which is now a step brighter than
stock's `#eceff4`. A dark-theme palette placed on light surfaces is not a tint
problem, and pretending otherwise would have meant re-gating to keep the look.

`themes/README.md` now carries its palette tables generated from the map itself,
including the two palettes that were missing from them, so a lifted role cannot
leave the documentation behind again.

### 2026-12-10 - FreeBuff's Order 3: three pass, one fails, eight findings

Reviewed at `e7e2502`. Verdicts: `REQ-LAYER-1` pass, `REQ-LAYER-2` pass,
`REQ-TOKENS-1a` pass, `REQ-PAINT-1` **fail**. Two blockers, three majors, three
minors, and not one of them was a style opinion.

**F-01 blocker, `REQ-PAINT-1`.** The claim was that no text is painted below its
palette value. It was false, and the way it was false is the interesting part:
`.classic-mention-overlay:selected` painted `onAccent` on a 35% accent wash. The
table scores `onAccent` on `accent`, and neither of those is the colour on the
screen - the screen shows the blend, and the blend was 1.62:1 on slate, 2.04:1 on
onyx. A near-black label on a half-lit violet wash.

The fix is in the instrument, not just the rule. `contrast.mjs` gained
`push_washed`: it resolves a `tint()` to the colour it actually draws over a
surface and scores that. Four composite pairs are gated now - selection on
`panel`, selection on `hover`, reacted reactions, mentions - and the table is 46
gated pairs per theme instead of 42.

Two rules changed because of what the composites said. The mention overlay takes
the same 16% wash and `accentSoft` label as the other accent highlights, which
passes at 4.3:1 at its worst. The destructive button lost its red label: red text
needed a wash to read as a button, and a wash made of the label can never pass
against the label - 2.72:1 at its worst on nord, and no lift fixes it. Body text
on the raised fill is 7.5:1 at worst across all eight palettes; the red edge and
the red hover carry the meaning. That is a visible change to a real button and it
is the honest one: a red label nobody can read is not a design, it is a bug with
a colour.

Nord's `accentSoft` went `#b3ecfd` -> `#b5eeff` - one 0.005 step - to clear the
selection-on-hover composite at 4.54. That is the whole cost of gating the class.

`themes/tests/tokens.test.mjs` fails if any rule paints a label on a `tint()`
that no `push_washed` call names, so the next one of these is a red test rather
than a review finding.

**F-02 blocker, `REQ-TOKENS-2`.** `build.mjs` had one deliberate line converting
the sheet to CRLF while `.gitattributes` stores `*.css` as LF. So regeneration
was always dirty with identical content, and `theme.test.mjs` was red on the
first run in a clean checkout and green on the second because the first run left
the CRLF file behind. The line is gone; the generator writes LF, which is the
only line ending the repository stores.

**F-03 major, `REQ-LAYER-1`.** The byte-stability check compared two installs
that both resolved stock from the backup, after eight installs of other themes
had already run. The transition that historically broke - install 1 reading
`res\css`, install 2 reading the backup install 1 wrote - was never compared.
The test now deletes the backup in the sandbox, installs (stock from `res\css`),
captures bytes, installs again (stock from the backup), and compares those two.

**F-04 major, the gate itself.** `run-all.ps1` launched five suites through
`$PSHOME\powershell.exe`. That file does not exist under PowerShell 7, the launch
failed, `$LASTEXITCODE` was never set, and the summary printed green over five
suites that never ran. The host is now resolved once (`powershell.exe`, else
`pwsh.exe`, else exit 1), `$LASTEXITCODE` is set to -1 before each launch so a
failure to start cannot inherit the previous suite's zero, and a missing
executable is recorded as 127. A gate that reports green for work it did not do
is the worst thing in a repository, and it was mine.

**F-05 major.** The palette list in `packaging.test.mjs` was derived with
`^  ([a-z0-9_]+): \{`, which silently drops a quoted key - proved against
`"ink-black"`, the exact key step 1 had to rename. The scanner now accepts a bare
or quoted key and a hyphen in the identifier.

**F-06 minor.** `base.test.mjs` exempted `border-*`, `outline-*` and
`background-*` from the colour-name scan, so `border-left: 1px solid white`
passed while the same colour written as a hex failed. The exemption was about how
a colour is spelled, not whether there is one. Every declaration's value is
scanned now, with a short keyword exception list for `transparent`,
`currentcolor`, `inherit`, `initial`, `unset` and `none`.

**F-07 minor.** `themes/base/base.css` named `.redesign/checks/base-literals.mjs`,
which has never existed. It names `themes/tests/base.test.mjs` now.

**F-08 minor.** The state paragraph said the slice was green while two blockers
were open. It says what is true.

### Evidence

- `node .redesign/tools/contrast.mjs` -> `8 themes, 368 gated pairs, 0 failed`,
  exit 0. 46 pairs per theme, four of them composites.
- `node themes/tests/tokens.test.mjs` -> 37 checks, exit 0, including the new
  tinted-label coverage check.
- `node themes/tests/base.test.mjs` -> 9 checks, exit 0.
- `node themes/tests/theme.test.mjs` -> 219 checks, exit 0.
- `node tests/packaging.test.mjs` -> 189 checks, exit 0.
- `themes/tests/apply.test.ps1` -> 86 checks, exit 0, including the new
  `install 1 from res\css and install 2 from the backup are byte-identical`.
- `themes/ink.css` on disk is CR 0, LF 1560 after regeneration.
- `tests\run-all.ps1` -> fourteen suites green, exit 0.

Worst text-on-a-surface pair is still 4.53 (slate and nord), so the composite
gates did not buy their margin by loosening anything.

### 2026-12-10 - step 2: motion is a three-state switch, and the file is left alone

Pushed at `8a0dc14`. `REQ-SET-1` passes on the built client, not on a
reimplementation of the loader: five ini states, each loaded twice, mode read
from stdout, SHA-256 of the fixture taken before the first run, between the
runs and after the second.

| State | reads | first launch | second launch |
| --- | --- | --- | --- |
| `[gui] animations=true` | `motion=on` | hash unchanged | hash unchanged |
| `[gui] animations=false` | `motion=off` | hash unchanged | hash unchanged |
| `[gui]` only | `motion=follow` | hash unchanged | hash unchanged |
| `animations=true` + `motion=2` | `motion=off` | hash unchanged | hash unchanged |
| `animations=false` + `motion=1` | `motion=on` | hash unchanged | hash unchanged |

25 checks, 0 failures, exit 0. Follow resolved to **off** on this desktop: the
machine's own "show animations in Windows" checkbox is clear, so a fresh
install here animates nothing until someone picks On. That is Follow working,
not a bug, but it is the reason step 3's live pass has to set the mode
explicitly before judging motion by eye.

**The design.** `[gui] motion` is an int with three stable values - 0 Follow,
1 On, 2 Off - and 0 is both the fresh-install default and what the key means
before it exists, so an older file cannot acquire a meaning it never had.
`[gui] animations` is not repurposed: it still governs animated images, and
`MigrateMotionPreference` reads it once, in memory, only when the new key is
absent. An explicit `motion` wins. Nothing is written by loading.

`ApplyMotionPreference` writes GTK's `gtk-enable-animations`, which is the
property the toolkit itself consults before running a transition, so the
sheet's durations and GTK's own movements stop together. Re-applied on
main-window focus-in, because the desktop setting can change while the client
is open.

**The file.** `Close()` used to call `save_to_file` on every exit, rewriting
the whole file with identical contents. It now saves only when a setting
differs from what was read, or when loading altered the KeyFile itself (the
token moving to the keychain, tracked by `m_file_dirty`). Without that, "two
launches changed nothing" was true of the settings and false of the file.

**One drift closed on the way.** `themes/README.md` still had six palette
tables; `ink` and `ink_black` were missing and three accent hexes were stale,
so the page documented palettes it had never seen. Regenerated from the map.

### Evidence

- `.redesign/check-settings.ps1` -> 25 checks, 0 failures, exit 0.
- `tests/packaging.test.mjs` -> 193 checks, 0 failures. Four new guards: the
  migration and its precedence, Follow asking the platform, the resolved answer
  reaching GTK and being re-read on focus, and `Close()` having a no-write path.
- Fourteen suites green, exit 0.
- `ninja -C build-standalone` links.
- Regeneration is byte-identical, unchanged from `06ec9f0`.

### Unverified, named rather than claimed

- **What Off looks like.** The transition table is fixed at the stylesheet, and
  GTK honours `gtk-enable-animations` for CSS transitions, but that is a
  documented behaviour, not something measured here. Step 3 needs a live pass
  with `motion=2`, `motion=1` and `motion=0` on a machine where nothing else is
  being clicked.
- **Idle CPU under 0.5% averaged over 60s.** The client was in use for the
  whole of step 2. Sampling a machine someone is typing on measures the typing.

Neither is a finding against the code; both are gaps in the evidence, and the
class of evidence that could close them is M/R, not S/X.

### 2026-12-10 - Order 4 findings closed

Fixed at `b87cdfa`. Six findings, five pass kept. The two that mattered were the
ones where the sheet said one thing and the screen said another.

| # | Was | Is | Proof |
| --- | --- | --- | --- |
| F-01 | `:focus` was a 22%/45% accent wash, 1.35-3.19 drawn | 2px solid `accent` | new tokens check: no `:focus` indicator is a `tint()` |
| F-02 | destructive = body text behind a red edge, edge 1.69-2.07 | solid `dnd` fill, `onAccent` label | `onAccent`/`dnd` 5.05:1 worst, `dnd`/`raised` 3.90:1 worst |
| F-03 | tint scan stopped at the template literal | whole-generator scan, split on `}` | planted a wash below the literal: now caught |
| F-04 | `run-all.ps1` skipped a missing suite | launched unconditionally, missing `-File` = 127 | renamed `closure.test.ps1`: RED 127, restored |
| F-05 | install 1 vs 2 compared bytes only | marker in `res\css` + printed "stock from" line | 89 checks, both source lines asserted |
| F-06 | close button hardcoded Adwaita red/white | palette `dnd`/`onAccent` | planted `#ff0000`: FAIL, restore: green |

**Contrast is 52 pairs per theme, 416 gated, 0 failed.** Six new pairs: the
destructive label, its hover and press washes, the fill against `raised`, body
text on the message hover wash, and the drag icon on its accent wash. Every one
of them is a colour the old table could not see - either a composite or a
surface nobody had named.

**The wash happened twice.** F-02's first fix laid a wash of the label colour
over the fill, and gruvbox - where `onAccent` on `dnd` is 5.05 to begin with -
dropped to 4.02 on hover. A wash of the text colour over the fill scores 5.36 at
its worst instead, so the fill lightens under the pointer and the label stays
readable. That is why the pair list has two `text` washes and not two `onAccent`
ones.

**Two guards were proved by breaking them.** The suite-missing gate went RED
with `exit 127` when `closure.test.ps1` was renamed, and the colour-literal guard
went FAIL when `#ff0000` was planted in a rule. A gate nobody has seen fail is a
gate nobody knows the shape of.

### Evidence

- `node .redesign/tools/contrast.mjs` -> 8 themes, 416 gated pairs, 0 failed.
- `themes/tests/tokens.test.mjs` -> 39 checks, 0 failures.
- `themes/tests/apply.test.ps1` -> 89 checks, 0 failures.
- `tests/packaging.test.mjs` -> 193 checks, 0 failures.
- Fourteen suites green, exit 0.
- Regeneration byte-identical across two consecutive runs.

### 2026-12-10 - Order 5 findings closed

Fixed at `1653e56`. FreeBuff's verdicts at `c4dbf72`: `REQ-PAINT-1` pass,
`REQ-TOKENS-1a` pass (52 pairs), `REQ-TOKENS-1b` pass (416 pairs),
`REQ-A11Y-1` fail, `REQ-SET-1` unverified - the last only because his runner has
no `build-standalone\abaddon.exe`; it is green here.

**The scanner was blind, and that is the finding that matters.** The tinted-label
walk split `build.mjs` on `}` and called each piece a rule. Every declaration
that interpolates a role ends in `${...}`, so the split cut at the
interpolation's own brace: 101 label lines, 0 matches, 226 pieces, both this
check and the focus-ring check green since they were written. Order 5 proved it
by planting a 90% wash and a 30% ring and watching the suite stay 39/0. The CSS
is now read as CSS - template literals only, `${...}` consumed as one opaque
token by brace depth, comments stripped, only the remaining braces delimiting
rules - and the same two plants now fail with the rule named.

**The composer ring was the last wash.** `tint(accent, "0.55")` on the message
input: 2.42 slate, 2.94 gruvbox, 2.77 nord. Solid accent border plus solid
accent shadow now.

**Two gates were believing themselves.** A hash cannot see a rewrite that kept
the bytes - measured by rewriting a fixture with its own content: same SHA-256,
moved `LastWriteTimeUtc`. The settings instrument now fingerprints content,
length and write time, and proves the fingerprint against a scratch file before
it measures anything. `run-all.ps1` now reads each suite's tally: no
`checks: N failures: M`, or zero checks, records exit 126. Proved by truncating
`closure.test.ps1` to zero bytes: RED 126, then restored byte for byte.

`apply.test.ps1` matched `res\css`, so a POSIX host that printed `res/css`
failed a suite that did its job; the pattern is `res[\\/]css`.

### Evidence

- `themes/tests/tokens.test.mjs` -> 40 checks, 0 failures; two planted defects
  fail it, restore is green.
- `.redesign/check-settings.ps1` -> 27 checks, 0 failures, including the
  fingerprint self-proof.
- `tests/run-all.ps1` -> 14 green; an emptied suite file is RED 126.
- `node .redesign/tools/contrast.mjs` -> 8 themes, 416 pairs, 0 failed.
- Regeneration byte-identical.

### Still unverified

- Whether GTK3 paints a `box-shadow` annulus outside the widget allocation. Both
  rings are solid accent either way; this is a screenshot, not a tree.
- Off on screen, and the 60-second idle CPU number. Both need the live client.

### 2026-12-10 - Order 6 findings closed

Fixed at `ce47e0a`. FreeBuff's review at `007e8c5` on `review/step-3`:
`REQ-A11Y-1` pass, `REQ-PAINT-1` pass but its guard has a hole, `REQ-SET-1`
unverified (his runner has no exe), `REQ-TOKENS-1a` and `-1b` pass.

**The guard was still a parser, and that was the finding.** Two instruments in a
row read a program as if it were text. The template-literal walker could not see
a rule assembled through a JavaScript variable, could not pair a label with a
wash on an ancestor selector, did not read `border-left-color`, and one backtick
in a JavaScript comment unbalanced the entire walk.

The guard now reads the eight generated sheets. They are committed, they are what
installs, and a colour in them is a hex or an rgba with a known alpha - nothing
to interpolate, nothing to concatenate, nothing to unbalance. Roles are parsed
out of `THEMES` so a literal names itself; the arithmetic mirrors
`contrast.mjs` exactly; the table stays the authority on what a pair is measured
against. Each relation is measured, not merely looked up: 176 label-on-wash
relations across 8 sheets.

**Four attacks, planted and regenerated, all answered:**

| plant | result |
|---|---|
| onAccent over a 90% accent wash on an ancestor selector | FAIL, `ink.css: .plant-parent label -> onAccent on accent@0.9` |
| the same wash arriving through a JavaScript variable | FAIL, `ink.css: .plant-concat -> onAccent on accent@0.85` |
| a 30% tint in `border-left-color` on a `:focus` rule | FAIL on all 8 sheets, the property named |
| a backtick in a JavaScript comment outside every template | green, 49 checks, sheets byte-identical |

A fifth check came with it: every label must be a palette role. `inherit`,
`initial`, `unset`, `transparent` and `currentColor` are keywords, not literals.

**`run-all.ps1` was reading half its own tally.** A suite printing
`checks: 5   failures: 3` and exiting 0 reported green. The tally is the suite's
own verdict and outranks its exit status now. Proved by replacing
`tests/launcher.test.ps1` with a script that prints exactly that, then restoring
it byte for byte.

### Evidence

- `themes/tests/tokens.test.mjs` -> 49 checks, 0 failures, 176 relations.
- `tests/run-all.ps1` -> 14 green; a suite that lies about itself is RED 1.
- `node .redesign/tools/contrast.mjs` -> 8 themes, 416 pairs, 0 failed.
- Regeneration byte-identical.

### Still unverified

- Whether GTK3 paints a `box-shadow` annulus outside the widget allocation.
- Off on screen, and the 60-second idle CPU number. Both need the live client.

### 2026-12-10 - Step 3 done: navigation

At `9a0e968`. Plan row 3, gate: every channel type renders with one icon family;
unread survives animations-off. The first half is now true by construction - one
function, one pen, five glyphs - and the second is true by construction too: the
weight and the pill are paint, not transition.

**What was actually wrong.** The list carried three icon families at once. A text
channel typed a `#` into its own label, a thread typed `- `, and a voice channel
and a stage each drew a different emoji from a 14pt Pango layout in "sans". Four
types, four sources: the hash took its size from the text renderer, the dash its
baseline, the speaker was an emoji at an optical size nothing else shared painted
solid white. One column that read as three lists stacked.

**One family.** `Glyph::Hash / Lock / Speaker / Tower / Thread`, a 12x12 box at
one weight, round caps and joins, `CairoUtil::PathRoundedRect` where a shape is
rounded. `ChannelData::Locked()` reads `ThreadMetadata::IsLocked` - the parser was
already logging that field and nothing consumed it - so a locked private thread
shows a lock.

**One chevron.** It drew two different polylines for its two states, so "the same
chevron, rotated" was a claim the code could not keep true. One path, a quarter
turn.

**Unread.** The pill is a rounded bar inset 1.5/2.0 so it reads as a mark on the
row rather than a border of it; the label goes to `Pango::WEIGHT_BOLD`.

**Colour from the sheet.** The list is Cairo, so no selector reaches it. Eight
sheets now carry `@define-color abaddon_glyph / abaddon_glyph_unread /
abaddon_glyph_selected / abaddon_unread`, each one a role the row already uses,
and `StyleContext::lookup_color` resolves them at paint time. Settings still win
when set.

**The gate for that, both directions.** `tokens.test.mjs` reads the names out of
`cellrendererchannels.cpp` and out of all eight sheets and requires the sets to be
the same: a name the sheet forgets makes `lookup_color` return false and the
renderer falls back to a colour the sheet did not choose; a name nobody looks up
is a role printed into eight files for nothing. 51 checks.

`@define-color` has no braces, so left in place it glued itself to the front of
the next rule's selector and the first rule in every sheet was skipped as
"starts with @". At-rules are stripped before the walk now.

**[gui] hide_muted_channels**, default false. Dimmed stays the default because
muting is a statement about attention, not existence; this lets the row leave the
list. The filter it lives in only ever ran in classic mode, so the switch would
have done nothing in the default layout - it runs for both now. Categories,
guilds and DM headers are left alone.

**Grid:** channel glyph 6 / label 21, thread 21 / 36, voice chevron 7 / glyph 21 /
label 36. The voice chevron moved off 24 and the emoji off x=1.

### Evidence

- `node themes/tests/tokens.test.mjs` -> 51 checks, 0 failures, 4 names x 8 sheets.
- `node .redesign/tools/contrast.mjs` -> 8 themes, 416 pairs, 0 failed.
- `tests/run-all.ps1` -> 14 green. `packaging.test.mjs` already ties every
  `AddSetting` to a README row, so the new key is covered by an existing suite.
- Regeneration byte-identical.
- `ninja -C build-standalone` links clean.

### Still unverified

- What any of it looks like. Every mark above is Cairo and needs the live client.
  The running instance holds the single-instance claim and the exe.
- The 60-second idle CPU number, and Off on screen. Same reason.

### 2026-12-10 - Step 3.5, the three list states

Committed at `882c40a`. Evidence in `.redesign/evidence/states-882c40a/`, nine
PNGs, one per list per state, produced by `.redesign/capture-states.ps1` against
that commit's binary.

**The gap this closes.** Three lists - channels, members, messages - could each be
empty, waiting, or refused, and only the message column said so out loud. The
channel list was a bare rectangle and the member pane was a scrolled window that
looked identical whether a channel had no members or the guild had not loaded.
`REQ-STATES-1` was the finding; `REQ-STATES-2` was that nothing had ever been
seen.

**One widget, one vocabulary.** `src/components/panestate.{hpp,cpp}`. The kind is a
style class rather than a parameter to a drawing call, so the sheet decides what
each state looks like and the widget decides nothing about colour.
`ApplyPaneStateClass` is the only place the three names are spelled, and the chat
column wears them through it - it keeps its own placeholder widget because it has
an action and a lead variant, but it no longer keeps a second copy of the string
literals, which is what `theme.test.mjs` reads. Both lists are `Gtk::Stack`s with
a state child now; `ChannelListTree::IsEmpty()` is the trigger; `MainWindow` feeds
all three panes from the same three facts it already had.

**What the capture turned up, and it is the reason the section exists.**

Two of these were shipped defects that every instrument in the repo was green
over:

| what | how it hid |
|---|---|
| `line-height` in the base layer | GTK3 has no such property. One refused declaration rejects the whole sheet; the strict reload keeps the last clean one, and on a cold launch there is none, so the window is drawn by the GTK theme alone. Every capture up to this point was a photograph of the wrong thing. |
| `font-feature-settings: "tnum" 1` | the trailing integer is junk to the parser, same consequence. Hidden behind the first one because the loader reported only the first error. |
| `MigrateMotionPreference` before `has_group` | `GKeyFile` throws instead of answering "no", the throw reached `terminate()` before a window, and every fixture in `check-settings.ps1` had a `[gui]` group - the instrument was green over a startup crash. |
| `show_all` un-hiding the action button | a state with no action drew a small blank accent pill under its sentence. `no_show_all` on the hint and the action; visibility is now a decision, not a default. |

The reload now logs **every** parse error instead of the first, because the sheet
is all-or-nothing and one error per launch is a fix loop measured in launches. The
21 property names in `tokens.test.mjs`'s `NOT_GTK3` were **measured** against the
parser, not guessed: a sheet declaring all of them plus four controls was loaded
and the log named exactly the 21. `letter-spacing`, `box-shadow` and
`font-feature-settings` are valid in GTK3 3.24 and are not on it.

**The capture is an instrument, not a screenshot script.** It fails when a state
opens no window, when the window in front is a dialog rather than the page, when
the frame is blank, when the frame was drawn without the theme's own sheet (it
reads the parse log), when a file is missing, and when two states of one list are
byte-identical. 47 checks. `--state=<list>:<kind>` exists only with `--stylebook`
and exits 2 without it.

**Stylebook.** The page gained a three-column state grid and the probe flag; the
probe carries its own single-instance mutex so it opens while the client runs, and
does not raise the client the way an unclaimed second copy would. Startup
dialogs - settings, emoji, cache, audio - are skipped in stylebook mode: a modal
in front of the page is what the capture would photograph.

### Evidence

- `pwsh .redesign/capture-states.ps1` -> 47 checks, 0 failures, nine PNGs, all
  PrintWindow, 274x251, 74-119 distinct colours each.
- `node themes/tests/tokens.test.mjs` -> 52 checks, 0 failures, 21 measured
  property names x 9 sheets.
- `node tests/packaging.test.mjs` -> 196 checks, 0 failures.
- `tests/run-all.ps1` -> 15 suites green, 16 with the states suite.
- `node .redesign/tools/contrast.mjs` -> 8 themes, 416 pairs, 0 failed.
- `.redesign/check-settings.ps1` -> 37 checks, 0 failures.
- `ninja -C build-standalone` links clean. Sheet regeneration at 230 rules.

### By eye

The nine read as designed. Empty is quiet, loading is muted, error is `dnd` with
one action, and the chart placeholder's sentence wraps in a cell instead of
running off both edges. The pane title is `type.strong` now: at `type.small` it
was the same size as its own hint, and a headline that is the same size as the
sentence under it is not a headline.

### Still unverified

- The 60-second idle CPU number, and Off on screen with `motion=0/1/2`. Both need
  the machine quiet.
- Whether GTK3 paints a `box-shadow` annulus outside the widget allocation.
- The states inside the live client, in their real panes: the capture photographs
  the widget tree at cell size, not the client's layout.
