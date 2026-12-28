# A save issued during a segment switch can land in the other segment

Reported by the second code review of the untitled-tab overwrite fix on 2026-12-03. Found by reading, not reproduced. Older than that fix.

Saves carry a workspace-relative path, and the backend resolves it against the active root (`resolve_root(None)`). Between the backend `switch_workspace` returning and the frontend `restoreSnapshot` swapping the stores, the editor still holds the old segment's buffer while the backend already points at the new segment. A save issued in that window writes the old segment's text to the same relative path in the new segment, if that path exists there. `useAutoSave.trySave` does not check `switchInProgress`. The window is one IPC return.

## Suggested direction

Pass the workspace root explicitly with every write (`update_note`, `write_plain_file`, `write_raw_note`), taken from `workspaceStore.info.root` when the buffer was loaded, and have the backend resolve against it. As a smaller step, make `trySave` and `saveNote` return early while `switchInProgress` is true.

## Status

Since 2026-12-28 `saveNote` and the actions that open a file refuse to run during the swap (`setSegmentSwapInProgress`). Writes that do not go through `saveNote` (link edits, moves, creates) still resolve against the active root, so the first direction above remains open for them.
