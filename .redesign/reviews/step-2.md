# Review: step 2, six fixes and five verdicts

Target: `c4dbf72` (master). Committed state only; the working tree was clean
before every command and nothing in it was edited. Falsifications ran on
`git archive c4dbf72` copies under `/tmp`.

Environment: Linux, Node 24.22.1, PowerShell 7.4.6 (portable). `tests/run-all.ps1`
needs `node.exe` and `pwsh.exe`, so the same two shims as Order 4 were placed on
the path and in `$PSHOME`. `bundle closure` is red here for one reason: it wants
`bash.exe` from Git for Windows, which this box does not have.

## Verdicts

| Requirement | Verdict | Evidence |
| --- | --- | --- |
| REQ-A11Y-1 [X] 3:1 for the focus ring on every surface it is drawn on | **fail** | the composer's focus indicator is a 55% accent wash, `build.mjs:1137-1139`, and it measures 2.42 on slate, 2.94 on gruvbox, 2.77 on nord; the ring rows the table scores are solid accent and pass, but this ring is not in the table and the guard at `tokens.test.mjs:247` reads only `box-shadow`/`outline`, so it cannot see a `border` |
| REQ-PAINT-1 [X] no text below its palette value | **pass** | `0` declarations of `color: ${tint(`, `0` of `color: rgba(`, `0` of `opacity:` in `build.mjs` and `base.css`; every rule that paints a label on a wash is a gated pair; the two rows that could not be paired by a block match are named in `contrast.mjs` and pass. The instrument that enforces this on the next change is dead (F-01), but the tree itself is clean |
| REQ-SET-1 [X] On / Off / Follow load, no rewrite | **unverified** | `build-standalone/abaddon.exe` is absent from this tree - `.redesign/check-settings.ps1` exits 1 at `:69-71` without it. The static guards in `packaging.test.mjs` are S evidence, not the X the requirement names. Even on a machine with the exe, the pass condition is an unchanged SHA-256 (`check-settings.ps1:52,121-122`), which cannot separate "did not write" from "wrote identical bytes" (F-04) |
| REQ-TOKENS-1a [X] `ink` passes every gated pair | **pass** | `node .redesign/tools/contrast.mjs --theme ink` -> `52 gated pairs, 0 failed`, exit 0 |
| REQ-TOKENS-1b [X] all eight palettes pass | **pass** | `node .redesign/tools/contrast.mjs` -> `8 themes, 416 gated pairs, 0 failed`, exit 0 |

Output, as printed:

```
node .redesign/tools/contrast.mjs        8 themes, 416 gated pairs, 0 failed   exit 0
node themes/tests/tokens.test.mjs        checks: 39   failures: 0              exit 0
node themes/tests/base.test.mjs          checks: 9    failures: 0              exit 0
node themes/tests/theme.test.mjs         checks: 219  failures: 0              exit 0
node tests/packaging.test.mjs            checks: 184  failures: 0              exit 0
pwsh themes/tests/apply.test.ps1         checks: 89   failures: 1              exit 1
pwsh .redesign/check-settings.ps1        FAIL build-standalone\abaddon.exe does not exist   exit 1
pwsh tests/run-all.ps1                   14 rows, theme installer RED (exit 1),
                                         bundle closure RED (exit 1)           exit 1
```

Two host notes, not findings: `packaging.test.mjs` prints 184 checks here against
the 193 in `PROGRESS.md`, because the bundle-inspection block is skipped when
`dist/` is absent (`packaging.test.mjs:20`); and `theme installer` is red here
for a path separator, which is F-06.

---

## F-01  BLOCKER  the tinted-label walk matches no label in the generator

- **Attacks:** the F-03 fix, and the coverage claim `REQ-PAINT-1` rests on.
- **Evidence:** `themes/tests/tokens.test.mjs:219` walks `source.split("}")` and
  `:220` requires the label to be `color: ${p.<role>};`. Every label in the
  generator is exactly that, and the `}` that ends `${p.text}` is the split
  delimiter, so no chunk can contain the `};` the regex needs. Counted on the
  committed source:

  ```
  chunks: 727   chunks containing a label followed by a brace: 0
  label matches after split on }:  0
  label lines in the raw source:   101
  ```

  Falsified both ways a label can be written:

  ```
  .probe-label { color: ${p.text};        background-color: ${tint(p.dim, "0.9")}; }
  .probe-shorthand { background: ${tint(p.accent, "0.35")}; color: ${p.onAccent}; }
  ```

  With either planted, `node themes/tests/tokens.test.mjs` prints
  `checks: 39 failures: 0`, exit 0. The `note 6 composite tints` line is the
  number of pairs in `contrast.mjs`; it does not say how many were matched,
  which is why a vacuous scan reads like a working one.
- **Fix:** replace `${...}` with a placeholder before splitting, then match
  `color:\s*T(\w+)` against the placeholder - or scan the resolved sheet, which
  has no interpolations left to confuse the brace walk.

## F-02  BLOCKER  the composer's focus indicator is still a wash, and 3:1 fails on three palettes

- **Attacks:** `REQ-A11Y-1` (`SPEC.md:183`), the same class as Order 4's F-01.
- **Evidence:** `themes/build.mjs:1137-1139` is
  `.message-input textview:focus { border: 1px solid ${tint(p.accent, "0.55")} }`.
  The textview has no fill of its own, so the 1px edge is drawn on the composer's
  `panel`. Composited with the same maths `contrast.mjs` uses:

  | palette | accent 55% on panel | palette | accent 55% on panel |
  | --- | --- | --- | --- |
  | slate | **2.42** | onyx | 4.23 |
  | abyss | 3.69 | ink | 3.20 |
  | nord | 3.04 | ink-black | 3.19 |
  | mocha | 3.56 | gruvbox | **2.94** |

  Two palettes fail against `panel` and a third fails against the `raised` fill
  if the widget ever gets one (nord 2.77). The table's `accent ring on panel` row
  scores solid accent - 5.22 on slate - so the requirement is green on a colour
  the composer does not draw, which is the exact defect F-01 was raised to close.
  The guard cannot catch it: `tokens.test.mjs:247` matches
  `(?:box-shadow|outline):\s*[^;]*tint\(`, and this is a `border`.
  A second, worse case: `build.mjs:1505-1506` is
  `.message-input entry, .message-input entry:focus { ... border: none;
  box-shadow: none }`, so the composer entry loses both the border and the 2px
  ring at focus and has no indicator at all.
- **Fix:** solid `accent` for the textview border (5.22 worst), and give the
  composer entry its ring back or state in the sheet that it may have none.

## F-03  MAJOR  the "no tinted focus ring" guard cannot fail either

- **Attacks:** the F-01 fix's own guarantee, which the order states as fact.
- **Evidence:** `themes/tests/tokens.test.mjs:241` splits on `}`, `:243` takes
  the selector from the last `{` - which for a rule whose body contains
  `${tint(...)}` is the `{` of the interpolation - and `:247` looks for the
  declaration in what is left, which no longer contains the property name.
  Falsified on a copy: `entry:focus { box-shadow: 0 0 0 2px ${tint(p.accent,
  "0.30")}; }` planted in place of `build.mjs:1178`, and
  `node themes/tests/tokens.test.mjs` still prints `checks: 39 failures: 0`,
  exit 0. The solid ring in the committed sheet is real; the check that is
  claimed to keep it solid is not.
- **Fix:** the same normalisation as F-01, plus `border-color` in the property
  list, since F-02 shows a focus indicator can be a tinted border.

## F-04  MAJOR  hash equality cannot see the rewrite `REQ-SET-1` is about

- **Attacks:** `REQ-SET-1`'s decide-by, and the changelog claim that `Close()`
  now leaves the file alone.
- **Evidence:** `check-settings.ps1:52` hashes with SHA-256 and `:121-122`
  compares `$before -eq $mid -eq $after`. A rewrite of identical bytes keeps
  that hash - measured:

  ```
  before                 7abebb86...501cdb
  after identical rewrite 7abebb86...501cdb
  hash equal: true | mtime moved: true
  ```

  So the instrument passes whether `Close()` returns early or calls
  `save_to_file` with nothing changed, and the file's mtime is the cheap signal
  that would tell them apart. This is not a finding against the code path -
  `src/settings.cpp:292,323` does return before `HandleWriteToken()` when
  nothing changed - it is a finding against the evidence: the property is
  asserted and not measured.
- **Fix:** capture `LastWriteTimeUtc` and the size before and after each launch
  and assert all three, or mark the fixture read-only for one run.

## F-05  MAJOR  `run-all.ps1` is green for a suite file that is empty

- **Attacks:** the F-04 fix. The missing-file half is genuinely fixed.
- **Evidence:** `run-all.ps1:57-60` records 127 when a `-File` target is absent,
  and `:65-67` resets `$LASTEXITCODE` before each launch, so neither the skip nor
  the stale-zero hole is left. What remains is that a suite is judged by its exit
  code alone. With `tests/ghost.test.mjs` truncated to zero bytes in a copy of
  the tree:

  ```
  == ghost mode
  == voice
  ...
  ghost mode         green
  ```

  No output, no check count, green. The summary has no idea whether a suite
  asserted anything, so "fourteen suites green" is a claim about processes that
  exited, not about checks that ran.
- **Fix:** require each node suite's output to contain a `checks:` line and a
  minimum count, and treat a suite with no output as 127.

## F-06  MINOR  the installer suite is red on any host that is not Windows

- **Attacks:** the F-05 fix's portability, and the number quoted for it.
- **Evidence:** `themes/tests/apply.test.ps1:161` asserts
  `$sourceLine -match "res\\\\css"`, which matches a literal backslash. On this
  host the install prints `stock from /tmp/.../app/res/css/main.css` and the
  suite reports `checks: 89 failures: 1`, exit 1, on that line only:

  ```
  ok   the first install carries a line only res\css could give it
  FAIL the first install names res\css as its stock source  stock from .../res/css/main.css
  ok   install 1 from res\css and install 2 from the backup are byte-identical
  ```

  The marker check and the byte comparison both pass, so the fix works; the
  assertion that names the source is the one thing that does not travel. The
  `89 checks, 0 failures` in `PROGRESS.md` is a Windows number.
- **Fix:** `-match "res[\\\\/]css"`.

---

## Answers to the six questions

**1. Is a 2px solid accent `box-shadow` a ring in GTK3, or a second border that
fills the widget?**

Neither description fits exactly. What `entry:focus` emits is
`themes/ink.css:960-962`: `box-shadow: 0 0 0 2px #c9a45c` - zero offset, zero
blur, 2px spread, no `inset`. Geometrically that is an annulus drawn *outside*
the border box, so it does not fill the entry: the padding box keeps its
`raised` fill. But it is not the only edge. `build.mjs:658-661` already sets
`entry:focus { border-color: accent; box-shadow: none }`, so the reader sees 3px
of accent - a 1px border plus a 2px ring - and the ring lands on the surface
behind the entry, which is why the `accent on <surface>` rows are the right ones
to score. The part I cannot decide from the tree is whether GTK3 paints the
outer 2px at all: an outer shadow needs space outside the allocation, and the sheet's own comment at `build.mjs:1187-1193` records the sibling case - an inset
shadow on a button "painted it as a filled square behind the rounded pill,
corners and all". One screenshot of a focused entry that has a neighbour 0px
away settles it, and that is the residual, not a finding. Check and radio are
drawn as a shadow on the gadget inside a padded button, so clipping there is not
plausible.

**2. The destructive button: whole fill, disabled, and is 3.90 enough?**

The gradient covers the padding box on hover and press, and the 1px border stays
solid `dnd`, so the boundary colour does not change under the pointer - the wash
only lightens the interior. Measured across all eight palettes with the table's
own maths: fill against `raised` goes 3.90 -> 4.15 -> 4.27 on nord (the worst
palette), and the label goes 5.05 -> 5.36 -> 5.49 on gruvbox, so the wash moves
the fill away from the label instead of toward it and no palette loses anything.
`:disabled` does still read disabled: `build.mjs:764-772` sets `raised`, `muted`
and `border`, wins on specificity over `:hover` by sitting later with equal
weight, and every one of those pairs is gated. 3.90 is enough when the fill is
the boundary: WCAG 1.4.11 asks 3:1 for a control's boundary, the row is in the
table, and nord is the palette that sets the floor, so the next change to `dnd`
or `raised` fails a red row instead of quietly going below an unmeasured line.

**3. Find a way to paint a label on a wash and stay green.**

There is no need to look for a clever one: the walk matches nothing at all
(F-01). Both a one-line rule and the `background:` shorthand with a `color:`
beside it run at `checks: 39 failures: 0`. Even with the split fixed, the walk
would still miss a tint written with single quotes, a wash built by a helper,
and - as F-02 proves for the ring check - any indicator written as a `border`.
The only wash pairs that can currently fail are the ones a human added to
`contrast.mjs`.

**4. What still passes in `run-all.ps1`?**

Node missing is handled: `run-all.ps1:73-77` exits 1 before any suite runs, so
the answer is "nothing passes". A missing `-File` is 127 (`:57-60`). A suite
file that exists and is empty is green (F-05), and so is a suite that exits 0
without printing anything. What the summary still does not prove is that a suite
that printed a green line ran the checks it claims - there is no minimum count
and no output assertion anywhere in it.

**5. Does the marker restore put the sandbox back, and could both installs read
the same wrong source and compare equal?**

The restore is exact: `apply.test.ps1:150` captures the bytes before the marker
is appended, `:173` writes them back before the final install, and the revert
check at `:182` then compares the reverted sheet against the bytes read from
`res\css` at the top of the suite - so a bad restore breaks a later check even
if nothing watches `res` directly.

Both installs reading the same wrong source and comparing equal is possible by
bytes alone, and the bytes prove nothing on their own: after the first install
the backup is a copy of `res\css\main.css`, so the two candidate sources are
identical and any resolver reads the same content either way. What rules it out
is the printed line, and that is a stronger link than it looks: `apply.ps1:101`
resolves `$stockPath`, `:102` reads `$stockPath`, and `:140` prints the same
variable, so the message cannot name a source the read did not use. The suite
asserts that line at `:161` and `:169`. So no - not silently. But the guard is a
log line, and a host that filters it (F-06) drops half of it.

**6. What does `check-settings.ps1` not prove, and is any of it claimed
elsewhere?**

It does not prove that the resolved answer reaches GTK: it prints
`resolved=on|off` and never observes `gtk-enable-animations`. It does not prove
that closing without an edit skipped the write (F-04). It does not prove what
Off looks like, which the header says itself. The parts that are claimed
elsewhere: `packaging.test.mjs` guards the migration, its precedence, the
`Platform::SystemPrefersMotion()` call and the `Close()` early return, all by
reading `src/` - that is S evidence, and it is the only evidence `REQ-SET-1` has
at this hash. `PROGRESS.md` says "25 checks, 0 failures" for this instrument; I
could not reproduce that number because the exe it drives is not in the tree.

---

## The two things declared unverified

Neither is decidable from the committed tree, and neither is a finding.

- **What Off looks like.** The decidable half - that `ApplyMotionPreference()`
  writes `gtk-enable-animations` from `ResolveMotion()` and is re-applied on
  focus - is in `src/abaddon.cpp:255-263` and `:412-419`, and
  `packaging.test.mjs` asserts it statically. Whether a transition visibly stops
  needs one screen. The cheapest evidence that would decide it is a pair of
  frame captures of the same hover with `motion=2` and `motion=1`, or a GTK
  debug log with `gtk-enable-animations` false - but no such file exists at this
  hash, and `.redesign/evidence/` does not exist yet.
- **Idle CPU below 0.5% over 60 seconds.** Not decidable from the tree: it needs
  the process. It is an M-class requirement with a named instrument in
  `PLAN.md`, and the file it should write is absent. Any reviewer with the exe
  can produce it with `Get-Counter '\Process(abaddon)\% Processor Time'` over 60
  samples on an idle desktop; until that file exists the correct verdict is
  unverified, not pass.

## What I did not decide

The ring's clipping (question 1), the two items above, and anything about how
these six fixes look on screen. Five verdicts were decided from the tree; one
failed and one has no evidence at this hash.
