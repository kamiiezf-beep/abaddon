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
| 0.5 | **Thin slice.** One palette entry, three base rules, one regeneration check, one evidence file, run end to end through implementer and reviewer | 0 | The pipeline's layer order, cascade, evidence format and verdict flow are proven on one trivial change |
| 1 | Base non-colour values (spacing, radii, type scale, row heights) + the Ink and True Black palettes + the three-slot apply order | 0.5 | `apply.ps1` writes stock + base + palette with a backup; no colour literal in the base layer; contrast green on all palettes |
| 2 | Motion plumbing: tokens as stylesheet values, `gtk-enable-animations` wired, Animations Follow system / On / Off with migration from the existing bool, live apply | 1 | Off is instant and loses no meaning; setting persists; idle CPU flat |
| 3 | Navigation: server rail, channel/DM list, chevrons that rotate, hash/speaker/lock set, unread by weight plus dot, hidden channels dimmed and collapsible with a hide setting, member-pane structure | 2 | Every channel type renders with one icon family; unread survives animations-off |
| 4 | Messages and composer: timestamp beside author, hover reveal for grouped rows, date dividers, brass new-messages divider, consistent reply header, failure wording, attachments as file rows, one composer container growing to 8 lines | 3 | Long channel scrolls with correct dividers; grouped rows keep one timestamp |
| 5 | Chat header, voice panel, member panel: two-line voice layout, icon buttons with tooltips and distinct toggles, grouped members with presence by shape | 4 | No overlap at minimum width |
| 6 | Transitions applied through the motion values | 5 | Motion tokens used, not retyped; nothing redraws while idle |
| 7 | Responsive verification across the breakpoints, HiDPI, fractional scaling, CJK/RTL/emoji | 6 | Each breakpoint verified at 100/150/200% from a geometry dump |
| 8 | Accessibility sweep | 7 | Keyboard-only pass; contrast tool green |
| 9 | Performance before/after numbers | 7 | Numbers in PROGRESS.md, no regression |
| 10 | Pre-publish: changelog, screenshots, README claims checked, licences | 9 | FreeBuff's audit has no blocker left open |


## Rules that bind every step

- One logical change per commit.
- `powershell -NoProfile -ExecutionPolicy Bypass -File tests\run-all.ps1` must be
  green before a commit, and the exact result goes in PROGRESS.md.
- No finding is ignored. Every review finding is either fixed or rejected with a
  one-line reason in PROGRESS.md.
- Olivia pushes. Nobody else.
