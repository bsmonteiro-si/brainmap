# Canvas file node scans `workspaceFiles` in a store selector

`canvasNodes.tsx` uses `useGraphStore((s) => s.workspaceFiles.includes(filePath))`. A Zustand selector runs on every store update of any field, so each file node on an open canvas scans the whole list on every `selectNode`, event, or topology change: O(file nodes × files). `CanvasPanel` and `CanvasEditor` also filter the full list in memos keyed on `workspaceFiles`.

## Proposal

Keep a `Set` of paths next to the array in `graphStore` (rebuilt only when the array identity changes) and select `set.has(filePath)`.

## Note

A file node that points into an ignored directory shows as missing since the ignore list landed, because existence is derived from this list.
