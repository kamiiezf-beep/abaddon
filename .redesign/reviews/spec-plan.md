# Review: SPEC.md and PLAN.md

Target: `2947f5f` (master). Working tree clean at the time of reading; every
citation below is from that commit.

Method: read the six documents at that hash, ran the two merged tools against
that tree, and counted what the spec does and does not say. No app source was
read beyond what `FINDINGS.md` cites, and nothing was edited outside this
directory.

Verdict: **three blockers, seven majors.** The slice cannot pass as written, and
the two token requirements cannot be met in the order they are scheduled.

---

## F-01  BLOCKER  missing requirement: empty, loading and connection-error states

- **Attacks:** the spec as a whole; `BRIEF.md:98`.
- **Evidence:** `BRIEF.md:98` requires "designed empty, loading and
  connection-error states". `SPEC.md` carries five requirements, at lines 54,
  68, 78, 88 and 100, and none of them is about a state. Keyword scan of
  `SPEC.md`: `empty` 0, `loading` 0, `connection` 0.   `PLAN.md` steps 3-5
  (`PLAN.md:39-41`) name no state work either.
- **Fix:** add `REQ-STATES-1..3` as `M`, decided by a per-state window dump the
  implementer attaches, and give them a step before step 5.

## F-02  BLOCKER  two slice requirements are decided by tools that do not exist

- **Attacks:** `REQ-LAYER-1`, `REQ-LAYER-2`, and the step 0.5 exit gate.
- **Evidence:** `ls .redesign/tools` prints `README.md contrast.mjs
  fixtures.mjs`. `SPEC.md:60` decides `REQ-LAYER-1` by "running
  `.redesign/tools/apply-probe.ps1`"; `SPEC.md:72` decides `REQ-LAYER-2` by
  `node .redesign/tools/base-literals.mjs`. Neither is in the tree. `SPEC.md:66` says "**Unverified if:** the probe has not been written yet", which is true of
  the spec's own slice on the day it was written.   `PLAN.md:36` makes step 0.5
  done when "the pipeline's layer order, cascade, evidence format and verdict
  flow are proven".
- **Fix:** order `apply-probe.ps1` and `base-literals.mjs` before step 0.5
  (`PLAN.md:36`), or
  restate both decide-by fields as `git show <hash> -- themes/apply.ps1` plus a
  reader that parses the sheet text, which is what the tools would do anyway.

## F-03  BLOCKER  REQ-TOKENS-1 cannot pass at step 1: the sequence is wrong

- **Attacks:** `REQ-TOKENS-1` (`SPEC.md:78`), `PLAN.md:37`.
- **Evidence:** `node .redesign/tools/contrast.mjs` at `2947f5f` prints
  `6 themes, 252 gated pairs, 86 failed`, exit 1. Per theme: slate 16, abyss 10,
  nord 26, mocha 11, gruvbox 13, onyx 10. Of the 86, `border` is 24 and
  `scroll` is 12 - 36 pairs, 42% of the total, and both are gated at 3.0.
  Onyx fails `border` at 1.12-1.26, slate at 1.14-1.36. The
  requirement also asks for eight palettes when the map holds six, so `ink` and
  `ink-black` must both be written and pass on the same day.   `PLAN.md:37` makes
  "contrast green on all palettes" the exit gate of step 1, which is the same
  step that only introduces spacing, radii, type scale and the two new palettes.
- **Why the sequence and not the requirement:** the target is right and it is
  reachable by lifting token values, so nothing in `SPEC.md:78` is false. What
  is wrong is putting it as a gate on step 1. Turning it green means restyling
  the borders of six palettes that already ship, which is design work no step
  owns, and it is scheduled before the base layer exists. The requirement is
  also wider than the brief: `border` and `scroll` are boundaries the brief
  never promised to change, and they are 36 of the 86 failures.
- **Fix:** split it. `REQ-TOKENS-1a` gates ink and ink-black now. `REQ-TOKENS-1b`
  re-measures the six after the base layer lands and records the delta per
  palette in `PROGRESS.md`. Move "all eight green" to its own step after step 1.

## F-04  MAJOR  REQ-TOKENS-2 is infeasible as worded: no `var()`, no second name

- **Attacks:** `REQ-TOKENS-2` (`SPEC.md:88`).
- **Evidence:** the dialect has no `var()` - `PROGRESS.md:41-44` records it, and
  the sheet is one concatenated file with no cascade layer that could hold a
  definition. `themes/build.mjs` retypes the same literal today:
  `transition-duration: 130ms` appears 12 times, at lines 891, 979, 1009, 1019,
  1030, 1107, 1122, 1353, 1386, 1404, 1423 and 1642.
- **Why it cannot hold:** "appears once as a definition and elsewhere only by
  name" needs a name that CSS can resolve. GTK3 CSS has none. The generated
  sheet will always contain the expanded value, so a `grep` for literals in
  component blocks will always hit, in every correct implementation.
- **Closest thing that does hold:** `themes/build.mjs` is JavaScript, so the one
  place a value is typed can be a `const` block at the top of that file, and
  every template hit becomes `${ledger.radius}px`. That is decidable two ways:
  `S` - grep for the literal in `build.mjs` outside the `const` block; `X` - run
  `node themes/build.mjs` and assert `git status` is clean, which proves the
  sheets are derived and not hand-edited.
- **Fix:** rewrite `REQ-TOKENS-2` against the generator, not the sheet, and drop
  "elsewhere only by name" for "no literal appears twice in `build.mjs` outside
  the constant block".

## F-05  MAJOR  a green contrast table still ships an unreadable timestamp

- **Attacks:** `REQ-TOKENS-1` as a certificate for the sheet.
- **Evidence:** `themes/build.mjs:932` sets
  `.message-container-timestamp { opacity: 0.55 }` on text painted with `dim`.
  On onyx the table scores raw `dim` on `bg` at 2.85; composited at 0.55 over
  `#000000` the same pair is **1.58:1**. On slate: 3.21 raw, **1.78:1**
  composited. `contrast.mjs` scores the map, not the paint - its own README says
  so at `.redesign/tools/README.md:121`.
- **Fix:** either add opacity compositing to the tool for text rules, or ban
  opacity on any text node in the base layer and pin the timestamp to a scored
  role. Until one of those lands, `REQ-TOKENS-1` can certify tokens, never the
  sheet.

## F-06  MAJOR  REQ-SHEET-1 is labelled X but needs the window

- **Attacks:** `REQ-SHEET-1` (`SPEC.md:100`).
- **Evidence:** `SPEC.md:21-22` defines X as "Decided by running a script
  against the repo ... No window needed". `SPEC.md:104-105` decides
  `REQ-SHEET-1` from "the app's own console log around the load, captured by the
  probe, at the commit under review", and the probe does not exist (F-02). A
  reviewer with no window cannot produce that log. The heading also uses
  `clean`, banned at `SPEC.md:42`, and its line carries no number, which is the
  one condition the ban allows for.
- **Fix:** relabel it `M`, name the capture (`Start-Process
  -RedirectStandardOutput`, per `FINDINGS.md`), and state the log path and hash
  the evidence must carry.

## F-07  MAJOR  missing requirement: keyboard access

- **Attacks:** `BRIEF.md:137`; no requirement ID exists to attack.
- **Evidence:** `BRIEF.md:137` requires full keyboard operation, logical tab
  order, arrow-key navigation and a visible 2px ring. Keyword scan of
  `SPEC.md`: `keyboard` 0. `PLAN.md:44` gives step 8 a "Keyboard-only pass" exit
  gate, which no requirement defines and no reviewer without a window can run.
- **Fix:** add three: focus ring ratio (`X`, the tool already scores the accent
  ring pair), tab order as an ordered widget dump (`M`), hit targets >= 32px
  (`M` from geometry). Name Olivia for the part that is taste.

## F-08  MAJOR  missing requirement: settings migration, which is a data-loss path

- **Attacks:** `RULES.md:47`, `FINDINGS.md:66`.
- **Evidence:** `FINDINGS.md:65-67` describes `gui/animations` (bool) becoming
  Follow system / On / Off. `PLAN.md:38` puts the migration in step 2. Keyword
  scan of `SPEC.md`: `migrat` 0. No fixture writes an `abaddon.ini`, and the
  client's settings file is not in `.redesign/fixtures/`.
- **Fix:** `REQ-SET-1` `[X]`: a script feeds three ini states - `true`, `false`,
  absent - through the loader and asserts On, Off, Follow system, plus one assert
  that a second run does not rewrite the file.

## F-09  MAJOR  missing requirement: responsive, and a step gate that depends on a later step

- **Attacks:** `BRIEF.md:125`, `PLAN.md:39`, `PLAN.md:43`.
- **Evidence:** `BRIEF.md:125` asks for a sensible minimum window size and four
  breakpoints. Keyword scan of `SPEC.md`: `responsive` 0, `breakpoint` 0.
  `PLAN.md:41` makes step 5 done when there is "No overlap at minimum width",
  but `FINDINGS.md:25` records "**No minimum window size is set anywhere.**", and
  breakpoints are step 7 (`PLAN.md:43`). Step 5 therefore has an exit gate that
  needs a value introduced in step 1 and an artifact produced in step 7.
- **Fix:** put the minimum size number in step 1, add `REQ-LAYOUT-1..4` as `M`
  with the four breakpoints, and move the "no overlap" gate to step 7.

## F-10  MAJOR  four exit gates are measurements with no instrument and no number

- **Attacks:** `PLAN.md:38`, `42`, `43`, `45`; the empty `M` class.
- **Evidence:** `PROGRESS.md:17-18` reports `M` 0 and `R` 0. The plan gates on
  "idle CPU flat" (`PLAN.md:38`), "nothing redraws while idle" (`PLAN.md:42`),
  "geometry dump" (`PLAN.md:43`) and "Numbers in PROGRESS.md, no regression"
  (`PLAN.md:45`). `PLAN.md:10` lists a perf tool as a FreeBuff deliverable, but
  no order ever set its output format, so there is nothing to read.
- **Fix:** define one evidence schema per step (JSON, one file, named producer),
  and put a number on each gate - for example idle CPU under 0.5% averaged over
  60s, geometry dump as widget name plus `get_allocation()` per breakpoint.

---

## Answer to the two questions

**1. REQ-TOKENS-1: the requirement is not wrong, the sequence is.**

The target is correct and reachable: `dim` at 2.85 and `border` at 1.26 on onyx
are token values, and a token value can be lifted. What is wrong is making
  "all eight palettes green" the exit gate of step 1 (`PLAN.md:37`). Green today
requires restyling borders, scrollbars and tertiary text in six palettes that
already ship, which no step owns, and it requires it before the base layer
exists. The requirement is also wider than the brief: `border` at 3:1 and the
scroll thumb at 3:1 are boundaries the brief never promised to change, and they
are 36 of the 86 failures. Narrow the gate, then schedule the rest.

**2. REQ-TOKENS-2: not achievable as worded, and the closest thing is the
generator.**

No CSS variable exists in this dialect, and the sheet is concatenated text, so
there is no name a component rule could use instead of a literal. The one place
a value can be typed once is `themes/build.mjs`, because it is JavaScript. That
version is decidable: grep for the literal in `build.mjs` outside the constant
block, and regenerate the sheets to prove they are derived. The current file
shows why it matters - `transition-duration: 130ms` is typed 12 times.

---

## What I would change before step 0.5 starts

1. Order `apply-probe.ps1` and `base-literals.mjs`, or rewrite those two
   decide-by fields to something that runs today.
2. Split `REQ-TOKENS-1`; move the six-palette lift out of step 1.
3. Rewrite `REQ-TOKENS-2` against the generator.
4. Add the three missing requirement families - states, keyboard, responsive
   and migration - with their evidence class and a number on each.

## Not checked

The look. Every finding here is a document or a command result. Nothing was
judged on how the app renders, and no per-state, per-keyboard or per-breakpoint
evidence exists at `2947f5f`, which is why those three are missing requirements
and not failed ones.
