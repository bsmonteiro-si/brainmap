# TypeScript errors break `check.sh` and `npm run build`

Observed 2026-11-27 while building the installed app.

`npx tsc --noEmit` in `crates/app` reports about 250 errors at `HEAD` (`ce03726`) and 252 in the working tree. `CanvasEditor.tsx` accounts for 171 of them and `canvasNodes.tsx` for 15. The rest are spread over `graphParticles.ts`, `undoStore.ts`, `api/mock/`, `editorStore.ts`, `cmMermaidDecorations.ts`, and several test files (stale DTO shapes such as `NodeDto` missing `modified` and `summary`, and `StatsDto` with an unknown `tag_count`).

## Consequences

- `scripts/check.sh` fails at the "Frontend: type check" step, so the documented quality gate has not been passing and the vitest step after it never runs.
- `npm run build` is `tsc && vite build`, so a plain `npm run tauri build` fails. The last successful release bundle dated from 2026-03-11.
- Dev mode is unaffected because Vite does not type-check, which is how this went unnoticed.

## What was done instead of fixing it

`scripts/install-app.sh` overrides `beforeBuildCommand` to `npx vite build`, so installing the app does not depend on the type check. That is a deliberate separation and should stay even after the errors are fixed.

## Suggested approach

Start with `CanvasEditor.tsx`: 171 errors in one file usually share one cause (a library type change in `@xyflow/react`, or one mistyped store selector). Fix that cause, then work through the remaining files, then confirm `check.sh` passes end to end.

## Also failing: `cargo fmt --check` (observed 2026-12-03)

`check.sh` stops even earlier, at the Rust format stage. `cargo fmt --all -- --check` reports 148 diffs at HEAD across `crates/cli` and `crates/mcp` (27 of them in `crates/cli/tests/cli_integration.rs`). The clippy, test, `tsc`, and vitest stages after it never run. Running `cargo fmt --all` once and committing the result clears this stage.

