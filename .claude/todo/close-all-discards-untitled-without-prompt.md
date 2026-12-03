# Close All / Close to the Right discard untitled tabs without a prompt

Observed 2026-12-03 while fixing the untitled-tab overwrite bug.

`closeAllTabsWithSave` and `closeTabsToRightWithSave` in `crates/app/src/stores/tabActions.ts` save the active dirty note and then drop every tab. Untitled tabs with content are dropped too, with no "Save / Don't Save / Cancel" dialog. The single-tab close paths (`TabBar.handleClose`, Cmd+W in `App.tsx`) do prompt.

Non-active note tabs that are still dirty (failed save, empty title) are dropped the same way. The comment in `tabActions.ts` says their state is "already snapshotted", which only means it is in `TabState`, not on disk.

## Suggested direction

Before closing several tabs, collect the untitled tabs with a non-empty `editedBody` and the note tabs with `isDirty`, and either prompt once or refuse and show a toast naming them.
