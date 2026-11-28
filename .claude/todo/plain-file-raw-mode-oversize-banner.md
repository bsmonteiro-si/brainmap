# Raw-mode oversize banner for markdown notes

## Context

The 5 MB plain-file size cap (`MAX_PLAIN_FILE_SIZE_BYTES` in `crates/app/src-tauri/src/handlers.rs`) rejects large files from `handle_read_plain_file`. The `EditorPanel` placeholder renders only when `!activeNote && !activePlainFile`, so placeholder-based surfacing works for the primary case (opening an oversize CSV).

Four raw-mode code paths in `editorStore.ts` call `readPlainFile(activeNote.path)` to fetch raw text for a markdown note while `activeNote` is populated:
1. `openNote` existing-tab raw-restore path.
2. `markExternalChange` activeNote-raw branch.
3. `resolveConflict("accept-theirs")` activeNote-raw sub-case.
4. `setViewMode("raw")` activeNote branch.

When these paths hit `PLAIN_FILE_TOO_LARGE` (a 5+ MB markdown note growing past the cap), the fallback silently reverts to edit mode with a `log.warn` and no user-visible signal.

## Why not fixed now

Fixing would require either:
- Nulling `activeNote` so the placeholder can render (hides the note body; costs the user their edit buffer).
- Adding a banner inside the note render branches when `plainFileError && plainFileErrorPath === activeNote.path`, similar to the `conflictState === "external-change"` banner at `EditorPanel.tsx:425-431`.

The banner is the better direction but is scope creep for the initial freeze fix.

## Proposal

Add a `PlainFileErrorBanner` component analogous to the conflict banner. Render it:
- In the note edit/preview/raw body when `plainFileError && plainFileErrorPath === activeNote.path`.
- Dismiss on any edit or on a user "Dismiss" button; auto-clear when `plainFileError` clears.

Update the four raw-mode paths to set `plainFileError` + `plainFileErrorPath` when `isPlainFileTooLargeError(e)`.

## Why this is low priority

Narrow edge case: requires a markdown note that grew past 5 MB externally. Backend `warn`-level log already surfaces the cause for debugging.
