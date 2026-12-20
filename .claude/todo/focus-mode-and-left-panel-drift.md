# Focus mode and the left panel can drift apart

This is a small UI state bug, noticed on 2026-12-19 while adding double-click on a tab for focus mode. It was not reproduced in the app.

`toggleFocusMode` in `uiStore.ts` sets `focusMode` and `leftPanelCollapsed` to the same value, but other paths change `leftPanelCollapsed` alone: the icon sidebar and Cmd+B (`IconSidebar.tsx` and the shortcut in `App.tsx`, both through `toggleLeftPanel`), a segment switch (`segmentStateCache.ts` restores `leftPanelCollapsed` from the segment's snapshot while `focusMode` is global), `setActiveLeftTab`, `openCanvasInPanel` and `setGraphFocus`, which set it to `false`, and the workspace-state reset in `uiStore.ts`, which also sets it to `false`. After one of those, `focusMode` can be `true` with the left panel open (or the reverse), and the next toggle from the ⤢ button, a tab double-click or Escape flips `focusMode` and forces the panel to match, which can look like nothing happened or like the panel moved the wrong way.

Options: derive focus mode from the panel state instead of storing both, or have every path that changes the left panel also update `focusMode`.
