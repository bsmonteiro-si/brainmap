# Fold key chords may collide with history navigation

Observed 2026-12-15 by the code reviewer of the LaTeX editor work, from reading the code. Not verified in the WebView.

`App.tsx` treats Cmd/Ctrl plus `[` or `]` as back and forward navigation without checking Alt or Shift. CodeMirror's fold key bindings are Ctrl-Shift-`[` and Cmd-Alt-`[` (and `]` to unfold). If the WebView reports `[` as `e.key` for those chords, the app-level handler navigates while the editor folds. The same applies to folds in markdown notes, which exist since the callout work.

## Proposal

Check in the running app what `e.key` is for the fold chords. If they collide, make the handler in `App.tsx` ignore the event when Alt or Shift is held.
