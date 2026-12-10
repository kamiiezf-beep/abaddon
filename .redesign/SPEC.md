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

Five requirements that prove the whole pipeline end to end. Claude's term: a
thin slice before the full spec.

### REQ-LAYER-1  [S]  three slots, fixed order

- **Statement:** `themes/apply.ps1` writes `css/main.css` as stock sheet, then
  base layer, then palette, in that order, and keeps `css/main.stock.css` as the
  untouched stock copy.
- **Decide by:** `git show <hash> -- themes/apply.ps1`, plus running
  `.redesign/tools/apply-probe.ps1` which prints the byte offset of each layer's
  first line.
- **Pass means:** three ordered layers, backup written once, re-running does not
  duplicate a layer.
- **Fails if:** a second run doubles the sheet, or a layer appears before the one
  it must follow.
- **Unverified if:** the probe has not been written yet.

### REQ-LAYER-2  [X]  no colour literal in the base layer

- **Statement:** the base layer contains no hex, `rgb(`, `rgba(` or named colour
  outside comments; every colour it needs arrives from the palette layer.
- **Decide by:** `node .redesign/tools/base-literals.mjs`.
- **Pass means:** zero hits, exit 0.
- **Fails if:** one hit is reported with `path:line`.
- **Unverified if:** the base layer does not exist yet - then the requirement is
  `not applicable`, not `pass`.

### REQ-TOKENS-1  [X]  every palette passes contrast

- **Statement:** all eight palettes - the six existing plus ink and ink-black -
  pass WCAG 2.1 at 4.5:1 for text and 3:1 for non-text UI, with no exception
  list.
- **Decide by:** `node .redesign/tools/contrast.mjs`, exit code.
- **Pass means:** exit 0, and the table's worst text ratio is printed.
- **Fails if:** any pair in any palette is under its threshold.
- **Unverified if:** a palette a requirement depends on is not in the map yet.

### REQ-TOKENS-2  [S]  one place per value

- **Statement:** every spacing, radius, type size and row height the review
  depends on is defined once in the base layer, and no component rule retypes a
  literal that the base layer already defines.
- **Decide by:** grep for literal `px` values in component blocks vs the base
  block.
- **Pass means:** a declared value appears once as a definition and elsewhere
  only by name.
- *Residual share:* whether the result actually looks like one system is R, and
  Olivia fills it.

### REQ-SHEET-1  [X]  the sheet parses clean

- **Statement:** the app loads `css/main.css` with zero CSS parse warnings, in
  every palette, at startup and after `View > Reload CSS`.
- **Decide by:** the app's own console log around the load, captured by the
  probe, at the commit under review.
- **Pass means:** no `Gtk-WARNING **: Theme parsing error` line between load and
  first paint.
- **Fails if:** any parse error line is captured.
- **Unverified if:** no log was captured at that hash.

## Why these five

They cover the four evidence classes, they are all decidable without taste, and
they exercise the three mechanisms that discovery says are the risky ones: layer
order, colour indirection, and the GTK dialect's silent drops.

The remaining requirements are written after the slice proves the format, in the
order of `PLAN.md`.
