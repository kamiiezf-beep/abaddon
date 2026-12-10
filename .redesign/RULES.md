# Redesign rules

These are the rules every agent on this job follows. They are not suggestions.
The brief is in `BRIEF.md`. The division of labour is in `PLAN.md`.

## 1. Roles

- **ollie (OpenCode)** owns the app source, `SPEC.md`, `PLAN.md`, `PROGRESS.md`. ollie implements.
- **FreeBuff** is read-only on app source. FreeBuff writes only to `.redesign/reviews/` and `.redesign/tools/`.
- **Claude** is the advisor. Claude does not write to the repo.
- **Olivia** owns the machine and the final call, including every push and every publish.

## 2. Who answers to whom

Olivia > ollie > FreeBuff. FreeBuff takes one work order per message from ollie and ships it whole. When the order is unclear, FreeBuff asks once, in one line, and continues with the useful reading.

## 3. Commit discipline

One logical change per commit. Commit message says what the change made true, in plain language, not what files moved.

## 4. Review target

FreeBuff reviews committed state only (`git show <hash>`), never uncommitted working-tree changes. If the working tree is dirty, say so and stop.

## 5. Evidence

No finding without evidence: `path:line`, a command and its output, or a screenshot path. A finding without evidence is deleted, not argued with.

## 6. No padding

Max 10 findings per review, ranked by severity. If fewer than 3 are real, say so.

## 7. Nothing ships unproven

A claim in the changelog that no check backs is removed, not softened. "All tests pass" means the exact command and its exit code are in PROGRESS.md.

## 8. Real data stays out

The repo is public. No tokens, no real usernames, no screenshots of real DMs, no settings files from a live install. Fixtures are fictional and generated.

## 9. No new dependencies without a written reason

Reason goes in the commit message. "It was easier" is not a reason.

## 10. Preserve what exists

Functionality, shortcuts and saved settings survive the redesign. Settings migrate, they are not reset.
