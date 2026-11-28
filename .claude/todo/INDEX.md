# Todo Index

<!-- One line per item, under 150 chars. Keep sorted by area. -->

- [CSV viewer — column virtualization](csv-viewer-column-virtualization.md) — horizontal virtualization for wide CSVs (100+ cols); currently rows are virtualized but cells render in full width (editor, perf)
- [CSV viewer — global find](csv-viewer-global-find.md) — Cmd+F find-in-text inside the CSV Text view and cross-column match in Data view (editor, feature)
- [CSV viewer — resizable columns](csv-viewer-resizable-columns.md) — drag-to-resize column widths; currently fixed at 180 px with ellipsis + hover tooltip (editor, polish)
- [CSV viewer — streaming for > 50 MB](csv-viewer-streaming.md) — chunked IPC + PapaParse `chunk:` so files above the 50 MB cap render incrementally (editor, feature). Supersedes old `csv-table-viewer.md`.
- [Per-worker app instances for E2E](e2e-per-worker-app-instances.md) — parallel E2E without shared state; each worker owns its own Tauri process (e2e, idea)
- [App install — review follow-ups](app-install-follow-ups.md) — iteration cap counts successful runs, two untested paths, `git status` failure read as clean, `tee` under pipefail (tooling, polish)
- [App install — stable code signature](app-install-stable-signing.md) — ad hoc signature changes on every build, so macOS may re-prompt for folder access after each auto-update (tooling, unverified)
- [Pre-push hook is not active](pre-push-hook-inactive.md) — `core.hooksPath` points at `.git/hooks`, so `.githooks/pre-push` and `check.sh` never run on push (tooling, decision)
- [TypeScript errors break check.sh and npm run build](tsc-errors-break-check-and-build.md) — about 250 `tsc` errors at HEAD, 171 in `CanvasEditor.tsx`; the type-check gate has not been passing (frontend, tech debt)
- [Plain-file raw-mode oversize banner](plain-file-raw-mode-oversize-banner.md) — surface PLAIN_FILE_TOO_LARGE in the four note-raw-mode fallback paths via a banner, not only a log line (editor, polish)
