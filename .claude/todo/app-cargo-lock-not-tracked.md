# The app's `Cargo.lock` is ignored by git, and a fresh resolve does not compile

`.gitignore` line 3 ignores every `Cargo.lock`, including `crates/app/src-tauri/Cargo.lock`. `CLAUDE.md` describes that file as part of the install fingerprint, but it only exists on this machine.

Observed 2026-12-14: a `git worktree` of `HEAD` has no lockfile, so cargo resolved `tauri` 2.11.6, which failed to compile (`no variant named UnexpectedMenuKind found for enum error::Error` in `tauri-2.11.6/src/menu/plugin.rs`, 9 errors). Copying the local lockfile into the worktree fixed the build.

Consequence: a fresh clone, an agent worktree, or a deleted lockfile cannot build the app, and the working versions are recorded nowhere. `tauri-plugin-mcp` is a git dependency without a pinned revision, which the lockfile also pins.

## Proposal

Track `crates/app/src-tauri/Cargo.lock` (and the workspace `Cargo.lock`, since the workspace builds binaries), by removing the ignore rule or adding negations.
