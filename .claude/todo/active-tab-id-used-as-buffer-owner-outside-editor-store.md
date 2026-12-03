# Code outside editorStore still takes the buffer's owner from `activeTabId`

Reported by the code review of the untitled-tab overwrite fix on 2026-12-03. Not fixed there because each item needs its own repro.

`editorStore` now keys every editor-to-tab write on `editorTabId()`. These callers still assume the active tab and the editor buffer are the same file:

- `useAutoSave.trySave`, Cmd+S and Cmd+W in `App.tsx`, `TabBar.handleClose` and `handleActivate`, and the untitled view in `EditorPanel.tsx` (`isUntitled ? activeTabId : undefined`).
- `FileTreePanel.handleDeleteConfirm` (around lines 1660-1678) has its own next-tab navigation. For a non-note neighbor it calls `openPlainFile(untitledId)`, so after deleting the active note next to an untitled tab the editor still holds the deleted note while the untitled tab is active. The reviewer ran this.
- The same function ignores a deleted active plain file, so the next auto-save recreates the file.
- `MoveToDialog.tsx` moves a folder with `api.moveFolder` only. It does not call `renamePathPrefix` and does not reload the editor, so open tabs under the folder keep their old paths.

## Suggested direction

Export `editorTabId()` from `editorStore.ts` and use it in the callers above. Route `handleDeleteConfirm` through `closeTabAndNavigateNext`. Make `MoveToDialog` share the folder branch of `executeMoveOrRename` in `FileTreePanel.tsx`. Add a case to `stores/tabActions.test.ts` for each.

## Added by the third review pass

- Closing the tab whose load is still pending leaves the editor on a note with no tab. Sequence: tabs A, B, C open, `openNote("A.md")` with the read held, `closeTabAndNavigateNext("A.md")`, release the read. The navigation to B is refused by the `isLoading` guard, the A load then completes, so `activeNote` is A while `activeTabId` is B, and clicking B does nothing. Edits still go to A's file. Same on the previous code. The reviewer ran this.
- Callers cannot tell that an open was refused or overtaken. `navigationStore.goBack` overtaken by another open leaves the history cursor and graph selection on one note while the editor shows another. `openNote` and `openPlainFile` could resolve to a boolean, as `openUntitledTab` now resolves to an id or null.
