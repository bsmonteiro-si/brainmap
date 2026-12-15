# `check.sh` does not run the Tauri crate's tests

Observed 2026-12-14. `crates/app/src-tauri` is excluded from the Cargo workspace, and `scripts/check.sh` only runs `cargo check` there. Its 175 tests (handlers, `tex_build`, the ts-rs export) never run through the script, and the ts-rs bindings in `crates/app/src/api/generated/` are only regenerated when someone runs `cargo test` in that directory by hand.

`cargo clippy --all-targets -- -D warnings` in that crate also fails on `HEAD` (redundant closures in `handlers.rs`, `new_without_default` on `AppState`, a `map_or` in `commands.rs`), and the script does not run it there either.

## Proposal

Replace the "Tauri crate: check" step with `cargo test` (which includes the check), and add fmt and clippy for that crate once its clippy findings are fixed. Related: `check-sh-fails-at-fmt-and-clippy.md`, `tsc-errors-break-check-and-build.md`.
