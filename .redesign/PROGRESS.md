# Progress

One line per step, then the evidence, then the review outcome.

## State

Phase 0 written. Thin slice (step 0.5) is next. FreeBuff is building the two QA
tools on `qa-tools`.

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

### Evidence

- `tests\run-all.ps1` last run 2026-12-10 before this work: twelve suites, all
  green.
- Build command and output path verified in `FINDINGS.md`.
