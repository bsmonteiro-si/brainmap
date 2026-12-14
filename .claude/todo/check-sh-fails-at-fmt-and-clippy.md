# `check.sh` fails at `cargo fmt` and `cargo clippy` on `HEAD`

Observed 2026-12-14 on `HEAD` (`25101d6`), before any working-tree change.

- `cargo fmt --all -- --check` reports 148 diffs, all in `crates/cli` and `crates/mcp` (whole files were never formatted). `crates/core` and `crates/app/src-tauri` are clean.
- `cargo clippy --all --all-targets -- -D warnings` fails with 10 errors in `crates/core`: `map_or` that can be simplified (`graph.rs:206-207`, `workspace.rs` in `scan_md_files` and its tests), `too many arguments` on `create_note` and `update_note`, a needless reference in `graph.rs:123`, and an `as_ref().map(|v| v.as_slice())`.

`check.sh` runs these two steps second and third, so it stops there and the tests, the Tauri check, `tsc` and vitest never run through it. Together with `tsc-errors-break-check-and-build.md` this means the script has not been a working gate.

## Proposal

One formatting-only commit for `crates/cli` and `crates/mcp`, then fix or `#[allow]` the clippy findings one by one.
