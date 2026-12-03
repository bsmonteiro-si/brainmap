# Scroll capture on tab switch may run after the editor store was swapped

Observed 2026-12-03, not verified in the running app.

`EditorPanel.tsx` captures scroll and cursor in an effect cleanup keyed on `activePath`. The cleanup runs when React commits the new `activePath`, which is after `editorStore` already holds the new tab's state. `setScrollCursor` then writes the old view's scroll position into the new tab's editor state and stash.

Whether this is visible depends on which `EditorView` the ref points at during the cleanup. If tabs sometimes reopen at the previous tab's scroll position, this is the place to look.

## How to check

Log `activeNote.path` and the scroll value inside the cleanup with `log.debug`, switch between two long notes scrolled to different positions, and compare with the restored positions.
