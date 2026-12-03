# Re-opening a renamed file first saves its dirty buffer to the old path

Reported by the second code review of the untitled-tab overwrite fix on 2026-12-03. Same behavior on the previous code.

After a rename or move, the callers run `tabStore.renamePath(old, new)` and then `openNote(new)` or `openPlainFile(new)`. The editor still holds the buffer under the old path, so the auto-save step inside `openNote` / `openPlainFile` calls `saveNote()` against the old path. For a note the backend rejects it. For a plain file `write_plain_file` recreates a file at the old path. The reviewer ran this with undo of a move: `writePlainFile("b.txt", ...)` after the file had moved back to `a.txt`.

The edit is not lost. It stays in the renamed tab's stash as dirty, but it is not auto-saved until the next keystroke or window blur.

This only happens when the buffer is still dirty at rename time, which the rename callers try to prevent by saving first (a failed save or an empty title leaves it dirty).

## Suggested direction

Give `editorStore` a `retargetPath(oldPath, newPath)` action that rewrites `activeNote.path` / `activePlainFile.path` in place, and call it from the rename sites instead of relying on a re-open. Then the buffer never points at a path that no longer exists.
