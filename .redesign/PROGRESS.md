# Progress

One line per step, then the evidence, then the review outcome.

## State

Phase 0 pushed at `5a222d1`. QA tools merged at `c21c598` and verified against
their own claims. Thin slice (step 0.5) is next. FreeBuff takes its second order
now: red-team of `SPEC.md` and `PLAN.md`.

## Requirement counts

| Class | Count |
| --- | --- |
| S | 2 |
| X | 3 |
| M | 0 |
| R | 0 (1 residual share noted inside REQ-TOKENS-2) |

Early read: the five slice requirements are all S or X. That is deliberate - the
slice exists to prove the pipeline, not the look.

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

### Evidence

- `tests\run-all.ps1` 2026-12-10 at `c21c598`: twelve suites, all green, exit 0.
- Contrast and fixture output at `c21c598`: quoted above, both re-run by hand.
