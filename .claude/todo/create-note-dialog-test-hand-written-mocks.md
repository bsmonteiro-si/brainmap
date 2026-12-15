# `CreateNoteDialog.test.tsx` mocks its stores by hand

Observed 2026-12-15 while adding the LaTeX kind to the dialog.

`crates/app/src/components/Editor/CreateNoteDialog.test.tsx` replaces `uiStore`, `editorStore`, `graphStore`, `tabStore` and `workspaceStore` with hand-written objects (`Record<string, unknown>` for `uiStore`), which `docs/extension-guides/add-unit-test.md` forbids in favor of real stores or `createMockStore`. The tests therefore assert calls on mocks (`openPlainFile` was called with a path) and cannot see whether the stores end up in the right state, for example whether the created file really becomes the open tab.

The tests for the LaTeX kind and for empty-folder tracking are in `CreateNoteDialog.realStores.test.tsx`, on real stores with an in-memory API bridge, and assert end state. The older tests are still in the hand-mocked file.

## Proposal

Move the remaining tests into `CreateNoteDialog.realStores.test.tsx` (note mode, file mode, create-and-link, save-as), then delete the hand-mocked file.
