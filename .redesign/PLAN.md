# Plan

Division of labour, from Claude, adopted as written.

| Job | Owner | Writes to |
| --- | --- | --- |
| Phase 0 discovery, SPEC, PLAN | ollie | `.redesign/` |
| Red-team SPEC and PLAN | FreeBuff | `.redesign/reviews/` |
| Implement each step, commit, update PROGRESS | ollie | app source |
| QA tools: contrast, screenshot, perf, fixtures | FreeBuff | `.redesign/tools/` |
| Review each step's commit against SPEC | FreeBuff | `.redesign/reviews/` |
| Pre-publish audit and changelog draft | FreeBuff | `.redesign/reviews/` |
| Final merge, publish prep, push | ollie, with Olivia's approval | — |

## Timing

1. Phase 0. ollie writes FINDINGS, SPEC and PLAN.
2. FreeBuff red-teams the spec.
3. FreeBuff builds the QA tools in parallel with ollie's first implementation step.
4. After each ollie commit, FreeBuff reviews the committed diff.
5. Run FreeBuff between steps, then confirm `git status` did not change.

FreeBuff does not write app code. If ollie's steps ever become the bottleneck,
FreeBuff gets a file-disjoint component in its own worktree and branch, and ollie
merges it.

## Steps

Claude revised this order after reading the discovery note. The reasoning is to
front-load risk and cross-cutting plumbing, and to defer anything that depends on
structure that is not finished.

| # | Step | Depends on | Done when |
| --- | --- | --- | --- |
| 0 | Phase 0: FINDINGS, SPEC, PLAN | — | Pushed |
| 0.5 | **Thin slice.** One palette entry (`ink`), three base rules, the three-slot installer, the base-layer suite, one regeneration check | 0 | `apply.ps1` writes stock, base, palette in that order and is byte-stable on re-run; `themes/base/base.css` has no colour literal; `ink` passes the full contrast table; thirteen suites green |
| 1 | Base values (spacing, radii, type scale, row heights), the `ink_black` palette, the minimum window size 520x400, and the `const` block for shared numbers in `build.mjs` | 0.5 | `REQ-TOKENS-1a`, `REQ-LAYER-1`, `REQ-LAYER-2`, `REQ-TOKENS-2` pass; `REQ-LAYOUT-1` has its number |
| 1.5 | **Contrast debt.** Lift `dim`, `muted`, `border` and `scroll` across the six existing palettes until `REQ-TOKENS-1b` is green, or write down why a given pair is decoration and should be ungated | 1 | `node .redesign/tools/contrast.mjs` exits 0 on all eight palettes, with the per-palette delta recorded in PROGRESS.md |
| 2 | Motion plumbing: values as consts, `gtk-enable-animations` wired, Animations Follow system / On / Off with migration from the existing bool, live apply | 1 | `REQ-SET-1` passes; Off is instant and loses no meaning; idle CPU below 0.5% averaged over 60s |
| 3 | Navigation: server rail, channel/DM list, chevrons that rotate, hash/speaker/lock set, unread by weight plus dot, hidden channels dimmed and collapsible with a hide setting, member-pane structure | 2 | Every channel type renders with one icon family; unread survives animations-off |
| 3.5 | **States:** empty, loading and connection-error for the channel list, message list and member list | 3 | `REQ-STATES-1` and `REQ-STATES-2` pass; nine state captures exist |
| 4 | Messages and composer: timestamp beside author, hover reveal for grouped rows, date dividers, brass new-messages divider, consistent reply header, failure wording, attachments as file rows, one composer container growing to 8 lines | 3.5 | Long channel scrolls with correct dividers; grouped rows keep one timestamp; `REQ-PAINT-1` holds |
| 5 | Chat header, voice panel, member panel: two-line voice layout, icon buttons with tooltips and distinct toggles, grouped members with presence by shape | 4 | Every control in these panes appears in the tab-order dump |
| 6 | Transitions applied through the motion values | 5 | Motion values come from the `const` block, not retyped; nothing redraws while idle |
| 7 | Responsive: the four breakpoints, HiDPI, fractional scaling, CJK/RTL/emoji | 6 | `REQ-LAYOUT-1` passes at 100/150/200% from a geometry dump; no overlap at the minimum width |
| 8 | Accessibility sweep | 7 | `REQ-A11Y-1`, `REQ-A11Y-2`, `REQ-A11Y-3` pass; keyboard-only pass recorded |
| 9 | Performance before/after numbers | 7 | Startup within 10% of the baseline, resident memory within 10%, idle CPU below 0.5% over 60s, all in `.redesign/evidence/perf-<commit>.json` |
| 10 | Pre-publish: changelog, screenshots, README claims checked, licences | 9 | FreeBuff's audit has no blocker left open |

## Evidence schema

Every `M` requirement and every measured gate writes one file under
`.redesign/evidence/`, named `<gate>-<commit>.json` or `.txt`. Each file carries
the commit hash it was taken at, the command that produced it, and the numbers.
A file without those three is not evidence and does not close a gate.

| Gate | File | Number |
| --- | --- | --- |
| sheet parse | `sheet-<palette>.log` | zero `Theme parsing error` lines |
| layout breakpoints | `geometry-<commit>.json` | allocation per pane at 520/600/800/1100 |
| tab order | `tab-order-<commit>.txt` | every focusable widget, one index each |
| hit targets | `targets-<commit>.json` | no control under 32x32 |
| states | `states-<commit>/` | nine PNGs, no duplicates |
| performance | `perf-<commit>.json` | startup, RSS, idle CPU |


## Rules that bind every step

- One logical change per commit.
- `powershell -NoProfile -ExecutionPolicy Bypass -File tests\run-all.ps1` must be
  green before a commit, and the exact result goes in PROGRESS.md.
- No finding is ignored. Every review finding is either fixed or rejected with a
  one-line reason in PROGRESS.md.
- Olivia pushes. Nobody else.
