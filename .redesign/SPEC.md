# SPEC

Every requirement here is written so a reviewer who cannot see the window can
still decide it. That means it sorts itself into one of four evidence classes
before it is written, and the class is part of the line.

## How a requirement reads

```
REQ-<area>-<n>  [S|X|M|R]  threshold
  Statement: one sentence, one verifiable claim.
  Decide by: the exact command or file a reviewer runs or reads.
  Pass means: the observable result.
  Fails if: the specific contradiction that counts as a fail.
  Unverified if: what the reviewer would need and does not have.
```

**Classes**

- **S - static.** Decided by reading the repo or by grep. No execution.
- **X - executed.** Decided by running a script against the repo: the generator,
  the contrast tool, a fixture schema check. No window needed.
- **M - measured.** Decided by a data file the implementer produced from the
  running app: a geometry dump, a timing sample, a log. The reviewer reads the
  file; it does not launch the app.
- **R - residual.** Needs a human eye. A residual requirement must name the gap
  and who fills it (Olivia, or a screenshot the implementer attaches). Residual
  is a legitimate answer, not a failure.

**Verdicts**

- `pass` needs positive evidence of the kind the class names.
- `fail` needs a cited contradiction: `path:line`, command output, or a value in
  a data file.
- `unverified` is the correct answer when the evidence is absent from what the
  reviewer was given. **Absence of evidence is never a fail.** The finding says
  what is missing and who can produce it.

**Evidence binds to a commit.** Every piece of evidence names the hash it was
taken at. A measurement from two commits ago is not evidence about HEAD.

**Banned words in a statement:** polished, calm, subtle, clear, consistent,
clean, premium, professional, nice, better - unless a number in the same line
defines them.

**Counts** (kept current in PROGRESS.md): how many requirements are S, X, M, R.
If most visual work is R, that is known early, and Olivia is the visual reviewer.

## Slice requirements

Eight requirements that prove the whole pipeline end to end. Claude's term: a
thin slice before the full spec. FreeBuff's review split two of them and added
`REQ-PAINT-1`, because a green contrast table without a paint rule certifies
tokens and not the sheet.

### REQ-LAYER-1  [S]  three slots, fixed order

- **Statement:** `themes/apply.ps1` writes `css/main.css` as stock sheet, then
  `themes/base/base.css`, then the palette, in that order, and keeps
  `css/main.stock.css` as the untouched stock copy.
- **Decide by:** `git show <hash> -- themes/apply.ps1`, plus
  `powershell themes/tests/apply.test.ps1`, which installs every palette into a
  temp sandbox and asserts stock-then-base-then-palette by byte offset.
- **Pass means:** three ordered layers, the backup written once, and a re-install
  that is byte-identical to the first install.
- **Fails if:** a second run changes a byte, the backup is overwritten with the
  themed sheet, or a layer appears before the one it must follow.
- **Unverified if:** the sandbox suite has not been run at that hash.

### REQ-LAYER-2  [X]  no colour literal in the base layer

- **Statement:** `themes/base/base.css` contains no hex, `rgb(`, `rgba(`,
  `hsl(` or CSS colour name outside comments; every colour it needs arrives from
  the palette layer.
- **Decide by:** `node themes/tests/base.test.mjs`, which is also part of
  `tests/run-all.ps1` as the "base layer" suite.
- **Pass means:** zero reported literals, exit 0.
- **Fails if:** one literal is reported with `path:line`.
- **Unverified if:** the base layer does not exist yet - then the requirement is
  `not applicable`, not `pass`.

### REQ-TOKENS-1a  [X]  the new palette passes contrast now

- **Statement:** `ink` passes every gated pair the contrast table defines - text at
  4.5:1 on each surface, UI at 3:1 - including the pairs where the label sits on a
  tinted fill rather than a role.
- **Decide by:** `node .redesign/tools/contrast.mjs --theme ink`, exit code.
- **Pass means:** exit 0, and no row marked FAIL.
- **Fails if:** any pair in `ink` is under its threshold.
- **Unverified if:** `ink` is not in the palette map at that hash.

### REQ-TOKENS-1b  [X]  every palette passes contrast, later and on its own step

- **Statement:** all eight palettes - the six existing plus `ink` and `ink_black`
  - pass the same gates.
- **Decide by:** `node .redesign/tools/contrast.mjs`, exit code.
- **Pass means:** exit 0, and the table's worst text ratio is printed.
- **Fails if:** any pair in any palette is under its threshold.
- **Unverified if:** a palette this requirement depends on is not in the map yet.
- **Why it is not a step-1 gate:** FreeBuff's review F-03 is right. 86 pairs fail
  today, 36 of them `border` and `scroll` at 3:1, and those are pre-existing
  values the brief never promised to change. Gating the whole set on the step
  that only introduces a palette would block the pipeline on debt that step did
  not create. The debt gets its own step, after the base layer lands, so it is
  paid once against a stable structure.

### REQ-TOKENS-2  [S]  one place per value, at the generator

- **Statement:** every shared numeric value the sheets use - transition
  duration, radii, row heights - is written once as a named const at the top of
  `themes/build.mjs` and interpolated into the template, and the number of
  literal occurrences of that value elsewhere in the template does not grow.
- **Decide by:** `node themes/tests/tokens.test.mjs`, which walks the generator
  for each token's definition site, for a literal of that value in the property
  the token governs, and for a token nothing reads; plus `node themes/build.mjs`
  followed by `git status --porcelain` (empty means the committed sheets match
  the generator).
- **Pass means:** each value has exactly one definition site, and regeneration
  produces no diff.
- **Fails if:** a value is typed literally in a template rule that a const
  already defines.
- **Why not the CSS:** FreeBuff's review F-04 is right and Claude's warning was
  the same one. GTK3 has no `var()`, and the sheet is concatenated text, so
  nothing inside the CSS can be given a name. The generator is the only place a
  name can live, and `transition-duration: 130ms` is already typed twelve times
  in the template - that is the defect this requirement names.
- *Residual share:* whether the result actually looks like one system is R, and
  Olivia fills it.

### REQ-PAINT-1  [X]  no text is painted below its palette value

- **Statement:** no selector that paints text applies `opacity` below 1, and no
  text colour is layered as a tint over a surface, so the ratio the contrast
  table reports is the ratio the screen draws.
- **Decide by:** `node .redesign/tools/contrast.mjs` for the tokens, plus a grep
  of `themes/build.mjs` and `themes/base/base.css` for `opacity:` on any rule
  whose selector can contain a label.
- **Pass means:** zero text-bearing rules with a fractional `opacity`.
- **Fails if:** a text colour reaches the screen through a compositing step the
  table does not model.
- **Why this exists:** FreeBuff's review F-05. `build.mjs` paints
  `.message-container-timestamp` at `opacity: 0.55` over `dim`. On onyx that is
  2.85 raw and 1.58:1 as drawn; on slate 3.21 raw and 1.78:1 as drawn. A green
  table would have shipped an unreadable 11px timestamp, because the tool scores
  the map and says so in its own README. The fix is the timestamp's own `dim`
  value and no opacity, so the table and the pixels agree.

### REQ-STATES-1  [S]  the three states exist for every list

- **Statement:** the channel list, the message list and the member list each
  have an empty state, a loading state and a connection-error state, and each is
  reachable from the code rather than only from a mock.
- **Decide by:** `git show <hash> -- src/` plus a grep for the class names the
  states apply, against `themes/build.mjs` rules that style them.
- **Pass means:** every list has all three, and every state class has a rule.
- **Fails if:** a list has no empty state, or a state class exists with no rule.
- **Why this is a blocker-shaped gap:** FreeBuff's review F-01. The brief asks
  for all three at `BRIEF.md:98`; the spec had no requirement for any of them,
  and the plan named no state work in steps 3 to 5.
- *Residual share:* whether a state reads as calm rather than broken is R.

### REQ-SHEET-1  [M]  the sheet loads with zero parse warnings

- **Statement:** launching the app with the sheet installed produces no
  `Gtk-WARNING **: Theme parsing error` line between process start and first
  paint, in every palette.
- **Decide by:** the captured log file, not a live window:
  `Start-Process .\abaddon.exe -RedirectStandardOutput .redesign/evidence/sheet-<palette>.log`,
  then a grep of that file for `Theme parsing error`.
- **Pass means:** zero matches, and the log names the commit it was taken at in
  a first line written by the capture script.
- **Fails if:** a parse-error line appears.
- **Unverified if:** no log exists for that palette at that hash.
- **Why M and not X:** it needs a running process, so it belongs to the same
  class as the geometry dumps. FreeBuff's F-06 is correct that X means "no window
  needed", and this needs one, even though nobody has to look at it.

## Cross-cutting requirements

These were missing from the slice and FreeBuff's review named them as blockers
and majors. They are written now, before the steps that depend on them.

### REQ-A11Y-1  [X]  the focus ring is visible

- **Statement:** the accent focus ring meets 3:1 against every surface it can be
  drawn on, in every palette that ships.
- **Decide by:** `node .redesign/tools/contrast.mjs --theme <name>`, the
  `accent ring on ...` rows.
- **Pass means:** the ring rows pass in the palettes the step touches.
- **Fails if:** one ring row is under 3.0.
- **Unverified if:** the palette is not in the map.

### REQ-A11Y-2  [M]  keyboard reaches everything in a defined order

- **Statement:** every interactive widget in the main window is reachable by
  Tab or arrow key in a documented order, and the order is dumped rather than
  described.
- **Decide by:** `.redesign/evidence/tab-order-<commit>.txt`, produced by the
  implementer walking the widget tree and printing each focusable widget's name
  and position in order.
- **Pass means:** every widget the brief lists for mouse use appears in the dump,
  and no two widgets share a position.
- **Fails if:** a widget is missing from the dump, or two share an index.
- **Unverified if:** no dump exists at that hash.
- *Residual share:* whether the order feels right to a human is R, Olivia.

### REQ-A11Y-3  [M]  hit targets are at least 32px

- **Statement:** every icon-only control has an allocation of at least 32x32.
- **Decide by:** `.redesign/evidence/targets-<commit>.json`, one record per
  control: class, width, height from `get_allocation()`.
- **Pass means:** no record under 32 in either dimension.
- **Fails if:** one is smaller.
- **Unverified if:** no dump exists.

### REQ-SET-1  [X]  the settings migrate without losing a choice

- **Statement:** `gui/animations` set to `true` loads as On, `false` loads as
  Off, and absent loads as Follow system; a second launch with no user action
  does not rewrite the file.
- **Decide by:** `.redesign/check-settings.ps1` (written with step 2), which
  feeds three `abaddon.ini` states through the loader and prints the resulting
  mode and the file's hash before and after.
- **Pass means:** On, Off, Follow system in that order, and an unchanged hash.
- **Fails if:** a state maps wrong, or the file changes on its own.
- **Unverified if:** the three-state mode does not exist yet - `not applicable`.

### REQ-STATES-2  [M]  the three states are photographable

- **Statement:** each of empty, loading and connection-error can be produced on
  demand and captured.
- **Decide by:** `.redesign/evidence/states-<commit>/`, one PNG per list per
  state, nine files, produced by the implementer's probe with the app launched
  against `fixtures/` data.
- **Pass means:** nine files exist and none is a duplicate of another state.
- **Fails if:** a file is missing, or two states are byte-identical.
- **Unverified if:** the directory is absent.
- *Residual share:* whether each state reads as designed is R, Olivia.
- **Why not S alone:** FreeBuff's F-01 asked for M. REQ-STATES-1 proves the
  classes exist; this proves the screen can show them, and it is the half a
  reviewer without a window can still check by file count and hashes.

### REQ-LAYOUT-1  [M]  the window has a minimum, and the breakpoints are real

- **Statement:** the main window refuses to shrink below 520x400, and at the
  four widths 400-600, 600-800, 800-1100 and 1100+ the layout branches at the
  documented boundary.
- **Decide by:** `.redesign/evidence/geometry-<commit>.json`, produced by
  resizing to each width and dumping every pane's `get_allocation()`.
- **Pass means:** each breakpoint shows the branch the brief names, and a resize
  below 520 leaves the window at 520.
- **Fails if:** a breakpoint width produces the wrong branch, or the window goes
  below the minimum.
- **Unverified if:** no dump exists.
- **Why the number is in the spec now:** FreeBuff's F-09. The plan gated a step
  on "no overlap at minimum width" while no minimum width existed anywhere and
  the breakpoints were three steps later. 520 is chosen so the under-600 drawer
  state is reachable on a 1366x768 laptop without the window becoming unusable.

### REQ-EVIDENCE-1  [S]  every gate has an instrument and a number

- **Statement:** every measured gate in `PLAN.md` names a file it writes, a
  producer, and a number it must beat.
- **Decide by:** reading `PLAN.md` and the `.redesign/evidence/` folder at the
  commit under review.
- **Pass means:** each `M` gate in the plan has a matching evidence file, and
  each number in the plan appears in that file.
- **Fails if:** a gate says "flat", "no regression" or "verified" with no number.
- **Why:** FreeBuff's F-10. Four gates were measurements with no instrument and
  no threshold. The thresholds now live in `PLAN.md`: startup within 10% of the
  baseline, resident memory within 10%, idle CPU below 0.5% averaged over 60
  seconds, and every geometry dump as widget name plus allocation per breakpoint.

## Why these

They cover the four evidence classes, they are all decidable without taste, and
they exercise the three mechanisms that discovery says are the risky ones: layer
order, colour indirection, and the GTK dialect's silent drops.

The remaining requirements are written after the slice proves the format, in the
order of `PLAN.md`.
