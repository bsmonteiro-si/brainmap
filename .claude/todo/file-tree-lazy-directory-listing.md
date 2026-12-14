# File tree: lazy per-directory listing

The frontend holds every workspace file path in `graphStore.workspaceFiles` and `buildTree` builds the whole tree from it. After the ignore list (`docs/decisions/008-ignored-directories.md`) the dissertation workspace still sends 39,853 paths; `buildTree` takes 19 ms in the WebView for that list and 114 ms (vitest) for 140,169. Cost still grows with workspace size, and every real add or remove rebuilds the whole tree.

## Proposal

List a directory's children on expand (a `list_dir(path)` command), keep only expanded directories in the store, and apply watcher events to the affected directory. This is what IntelliJ and VS Code do.

## Why deferred

`workspaceFiles` is a flat list with several consumers: `FileTreePanel` (tree, fuzzy filter, name collision checks), `MoveToDialog` (folder list), `CanvasPanel` and `CanvasEditor` (file pickers), `canvasNodes.tsx` (existence check), `ConfirmDeleteDialog` (counts), `segmentStateCache`. The fuzzy filter needs the full list or a backend search. It is a redesign, not a patch.

## Notes

- Rendering is not virtualized either: expanding a directory with thousands of direct children creates one DOM row per child.
