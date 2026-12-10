# Progress

One line per step, then the evidence, then the review outcome.

## State

Step 0.5 (thin slice) is pushed at `e7e2502` and under review by FreeBuff. Step 1
is implemented on top of it: the shared-number block, the True Black palette and
the window minimum. Step 1.5 (contrast debt across the six old palettes) is next
and is the only thing standing between `REQ-TOKENS-1b` and green.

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
