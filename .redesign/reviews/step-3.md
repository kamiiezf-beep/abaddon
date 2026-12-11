# Review: step 3, the scanner reads CSS now, and two washes it still cannot see

Target: `8d3c231` (master). Branch `review/step-3`, cut from `8d3c231` because
`review/step-2` was one commit behind. Committed state only; the working tree was
clean before every command and no app source was edited. Falsifications ran on
`git archive 8d3c231` copies under `/tmp`.

Environment: Linux, Node 24.22.1, PowerShell 7.4.6 (portable). `tests/run-all.ps1`
needs `node.exe` and `pwsh.exe`, so the same two shims as Orders 4 and 5 were
placed on the path and in `$PSHOME`. `patches` is red here because it wants a
Windows `git` checkout and `bundle closure` because it wants `bash.exe` from Git
for Windows; both are host limits, not findings.

## Verdicts

| Requirement | Verdict | Evidence |
| --- | --- | --- |
| REQ-A11Y-1 [X] 3:1 for the focus ring on every surface it is drawn on | **pass** | the composer edge is `border: 1px solid ${p.accent}` plus `box-shadow: 0 0 0 1px ${p.accent}` (`build.mjs:1143-1144`), so it is the colour the table scores. Every `:focus` rule in the sheet paints a solid palette role: `entry:focus` `build.mjs:1183`, `button:focus` `:1204`, the accent-filled buttons in `onAccent` `:1213`, check/radio `:1225`. 32 ring rows, worst 4.53 (nord, hover); the `accentHover` the hover ring draws is 5.06-14.99 on the four surfaces. The annulus question is below, still unverified and still declared. |
| REQ-PAINT-1 [X] no text below its palette value | **pass** | `0` declarations of `opacity:` in `themes/build.mjs` and `themes/base/base.css` (the only hit is a comment at `build.mjs:382`); the walk that pairs labels with washes is real now and reports `226 rules walked` with `0` unpaired. The tree is clean. The instrument that keeps it clean has a hole - F-01. |
| REQ-SET-1 [X] On / Off / Follow load, no rewrite | **unverified** | `pwsh .redesign/check-settings.ps1` prints `FAIL /tmp/o6-run/build-standalone/abaddon.exe does not exist`, exit 1. The instrument is sounder than it was (content, length and write time; 27 checks) but it is still an execution, and there is no exe on this box. `--print-motion` exists (`src/abaddon.cpp:1562`), so the instrument will have something to read on a machine that has one. |
| REQ-TOKENS-1a [X] `ink` passes every gated pair | **pass** | `node .redesign/tools/contrast.mjs --theme ink` -> `52 gated pairs, 0 failed`, exit 0. Nothing that moved touches the table. |
| REQ-TOKENS-1b [X] all eight palettes pass | **pass** | `node .redesign/tools/contrast.mjs` -> `8 themes, 416 gated pairs, 0 failed`, exit 0. |

Output, as printed:

```
node themes/tests/tokens.test.mjs    40 checks, 0 failures                         exit 0
node .redesign/tools/contrast.mjs    8 themes, 416 gated pairs, 0 failed           exit 0
pwsh .redesign/check-settings.ps1    FAIL build-standalone/abaddon.exe does not exist  exit 1
pwsh tests/run-all.ps1               14 rows: 12 green, patches RED (126),
                                     bundle closure RED (1)                        exit 1
```

`theme installer` is green here for the first time: F-06 is closed. `design
tokens`, `base layer` and `theme cascade` are green, so the composer change
regenerated the eight sheets and still matches the generator
(`theme.test.mjs:448-450`).

## The attacks, and what each one did

Every row is a plant in a `/tmp` copy of `8d3c231`, then `node
themes/tests/tokens.test.mjs`.

| Input | Result |
| --- | --- |
| label on a 90% accent wash, both declarations in one rule (the Order 5 plant) | FAIL, `the label on a tinted fill` names the pair - closed |
| the same rule emitted from a template inside `${...}` | FAIL - the walker keeps the interpolation opaque, so the pair landed in the enclosing rule and was seen |
| label on a 90% wash with the colour on a **descendant** selector, wash on the row | **green** - F-01 |
| a whole rule built by string concatenation inside an interpolation | **green**, and the rule ships: `themes/slate.css:585` is `background-color: rgba(142, 114, 255, 0.90); color: #e7eaf0;` - F-01 |
| tint inside a `border` shorthand on `:focus` | FAIL - the four-value shorthand is read |
| `border` first, `border-color: tint(...)` after it | FAIL - read |
| `outline-color: tint(...)` | FAIL - read |
| tinted `box-shadow` on a `:focus` child selector | FAIL - read |
| `border-left-color: tint(...)` | **green** - F-02 |
| one backtick in a JS comment before the first template | RED, but for the wrong reason: `8 rules walked` - F-04 |

## F-01  BLOCKER  the tinted-label guard reads the source, so a label on a wash can still ship unseen

- **Attacks:** the F-01 fix, and the coverage `REQ-PAINT-1` rests on.
- **Evidence:** `themes/tests/tokens.test.mjs:299-311` pairs a rule's `color` with
  the `tint()` in **the same** `rule.body`. Two plants, both in a copy of
  `8d3c231`, both `checks: 40   failures: 0`, exit 0, `228 rules walked`:

  ```
  .motion-row:hover {
      background-color: ${tint(p.accent, "0.90")};
  }

  .motion-row:hover .motion-row-label {
      color: ${p.text};
  }
  ```

  and, in one rule but written as a concatenation:

  ```
  ${".motion-concat-probe { background-color: " + tint(p.accent, "0.90") + "; color: " + p.text + "; }"}
  ```

  The second one builds and ships: `node themes/build.mjs` then
  `themes/slate.css:585` reads
  `.motion-concat-probe { background-color: rgba(142, 114, 255, 0.90); color: #e7eaf0; }`,
  and the gate is still 40/0. That is a label on a 90% wash, in the installed
  sheet, with the guard silent - `text` on `accent@0.90` is 3.43 on slate, 1.65
  nord, 1.87 abyss, 1.80 onyx, 1.68 mocha, 2.10 gruvbox, 2.30 ink, 2.50
  ink_black. Seven of eight palettes are under 3:1 and one is under 2:1.
- **Why it is the same finding again:** the walk still reads text, not
  declarations. It reads template bodies and nothing else, so any CSS the
  generator produces another way is exempt, and it compares inside one rule, so
  a container that paints a wash and a child that sets the label are never put
  together. The shipped sheet is written the container way - `.member-list row`
  and `checkbutton:disabled label` are separate rules.
- **Fix:** scan the resolved sheet (`themes/<palette>.css`), not the generator.
  Map each `rgba()` back to a role and an alpha from the palette it came from,
  then walk selectors with ancestor knowledge: for each rule with a tint fill and
  no `color` of its own, gate the pairs formed by every later rule whose selector
  extends it. That also closes the concatenation hole for free.

## F-02  MAJOR  the focus guard cannot read `border-<side>-color`

- **Attacks:** the F-03 fix, and `REQ-A11Y-1`'s ring claim.
- **Evidence:** `themes/tests/tokens.test.mjs:327-329` matches
  `border-(?:top|right|bottom|left|color|width|style):`. `border-left-color:`
  never satisfies that alternation - the side name is followed by `-color`, not
  `:`. Planted in a copy of `8d3c231`:

  ```
  .motion-focus-probe:focus {
      border: 1px solid transparent;
      border-left-color: ${tint(p.accent, "0.30")};
  }
  ```

  `checks: 40   failures: 0`, exit 0. All three sibling longhands escape the
  same way, and this is how a focus edge is written when only one edge is meant
  to show. The colour it hides is not subtle: accent at 30% over `panel` is
  1.54-1.99 against the panel, a ring that cannot be seen. The same wash written
  as `border-color:` or inside `border:` fails correctly, so the guard is one
  alternation short of complete.
- **Fix:** match any property that begins with `border` or `outline`, e.g.
  `/\b(?:border|outline)(?:-[a-z]+)*\s*:\s*[^;]*tint\(/`.

## F-03  MAJOR  `run-all` parses the failures count and then ignores it

- **Attacks:** the F-05 fix.
- **Evidence:** `tests/run-all.ps1:77` captures both numbers,
  `checks:\s*(\d+)\s+failures:\s*(\d+)`, and `:81` tests only `Groups[1]`. With
  `tests/ghost.test.mjs` replaced in a copy of `8d3c231` by

  ```
  console.log("checks: 5   failures: 3");
  process.exit(0);
  ```

  the summary row reads `ghost mode green` - the suite says it failed three
  checks and the runner records a pass. `checks: 1   failures: 0` is green too.
  So the answer to the order's question is yes: the tally is a claim the suite
  makes about itself, and the runner only listens to the half that flatters.
  (Overall exit is 1 on this box for `patches` and `bundle closure`; the row is
  the evidence, not the total.)
- **Fix:** treat `failures > 0` as red whatever the process exit code says.
  Then add the expected count per suite to `run-all.ps1` (`design tokens` 40,
  `themes` 219, `base layer` 9, ...) and fail a suite that reports fewer, so a
  stub cannot satisfy the gate by printing a small number.

## F-04  MINOR  one backtick in a JS comment makes the scanner measure JavaScript

- **Attacks:** `cssBodies`, `themes/tests/tokens.test.mjs:212-247`.
- **Evidence:** `:218` and `:228` toggle `inTemplate` on every backtick in the
  file, comments and strings included. One added comment line before the first
  template, holding a single backtick and nothing that closes it, inverts the walk
  for the rest of the build: the suite prints `note 6 composite tints named in
  contrast.mjs, 8 rules walked` and fails `the scanner finds the sheet's rules`
  (`:296`). The sheet is fine; the reader is wrong. It is not a hole today - it
  goes red - but the guard is one comment away from a false red that blames the
  themes, and its correctness rests on an even backtick count plus a floor of
  100 rules.
- **Fix:** strip `//` and `/* */` comments and quoted strings before the
  backtick pass, the same way the hex check already does at `:169-172`.

## What is still not decided

- REQ-SET-1, as above: no `abaddon.exe` on this machine. Nothing in the tree
  decides it - the mapping and the "does not write twice" claim are behaviour of
  a built binary.
- Whether GTK3 paints a `box-shadow` annulus outside the widget allocation. Both
  rings are solid accent either way, so this changes the *look* of the ring, not
  its ratio.
- What Off looks like on screen, and the 60-second idle CPU number. Both need the
  live client.
- The settings fingerprint cannot see a write that restores the timestamp. I
  measured it on this box with the script's own `Get-Stamp` logic: an in-place
  rewrite with `SetLastWriteTimeUtc` back to the old value keeps the stamp, and
  so does a replacement by rename with the time preserved; different bytes are
  caught. That is not a finding - nothing in the loader restores a timestamp,
  and the case the fingerprint was built for (a save of identical content) is
  caught because the clock moves. It is the limit of the instrument, written here
  so the next reviewer does not have to measure it again.
