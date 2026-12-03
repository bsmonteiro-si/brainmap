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
- [Close All / Close to the Right discard untitled tabs silently](close-all-discards-untitled-without-prompt.md) — multi-tab close drops untitled and still-dirty tabs with no prompt (editor, data loss)
- [Scroll capture runs after the editor swap](editor-scroll-capture-runs-after-tab-swap.md) — `EditorPanel` cleanup may write the old tab's scroll into the new tab (editor, unverified)
- [E2E async `executeJs` results are ignored](e2e-async-executejs-results-ignored.md) — two canvas specs read values from async snippets that never arrive; seed restore in `canvas-undo-scope` never runs (e2e, bug)
- [Buffer owner taken from `activeTabId` outside editorStore](active-tab-id-used-as-buffer-owner-outside-editor-store.md) — delete-confirm navigation, `MoveToDialog` folder move, auto-save and shortcuts still assume active tab equals buffer (editor, bug)
- [Rename re-open saves dirty buffer to the old path](rename-reopen-saves-dirty-buffer-to-old-path.md) — a still-dirty plain file is recreated at its old path after a move; edit survives in the tab stash (editor, bug)
- [Save during segment switch targets the other segment](save-during-segment-switch-targets-other-segment.md) — writes use a relative path resolved against the backend's active root; one-IPC window (editor, unverified)
