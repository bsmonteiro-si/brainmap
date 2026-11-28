# Pre-push hook is not active

Observed 2026-11-27 while adding the app install hooks.

`git config core.hooksPath` returns the absolute path `<repo>/.git/hooks`, set in `.git/config`. That directory held only `*.sample` files, so `.githooks/pre-push` never runs and `scripts/check.sh` is not enforced on push.

## Decision needed

Either run `git config core.hooksPath .githooks` so the push gate is real, or decide the full check on every push is too slow and say in `CLAUDE.md` § Verification that the check is manual. `CLAUDE.md` now documents both activation routes but does not pick one.

## Notes

- `check.sh` cannot pass today regardless: see `tsc-errors-break-check-and-build.md`. Activating `pre-push` before fixing that would block every push.
- A relative `core.hooksPath` resolves against each worktree root, so agent worktrees under `.claude/worktrees/` would run the same hooks. `check.sh` in a worktree without `node_modules` fails at the frontend steps.
- The app install hooks (`post-commit`, `post-merge`) are wired through symlinks in `.git/hooks`, which is why they work with the current setting. If `core.hooksPath` moves to `.githooks`, those two symlinks become redundant and can be deleted.
