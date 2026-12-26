---
type: debt
area: canvas
source: tab reorder fix, 2026-12-26
---

The canvas file browser drawer drags files onto the canvas with HTML5 drag and drop (`draggable` and `onDragStart` in the drawer item, `handleDragOver` and `handleDrop` in `CanvasEditor.tsx`). With `dragDropEnabled: true`, Tauri takes native drags for file drops, which broke tab reordering for the same reason. The drawer was not tested in the app.

The drag handlers of tauri-runtime-wry 2.10.1 and wry 0.54.3 skip the WebView on macOS, so the drop never reaches the canvas. Move it to mouse events as `useTabDrag` in `TabBar.tsx` does.
