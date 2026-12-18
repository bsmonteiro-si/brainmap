# E2E screenshot captures the installed app's window

This is an e2e tooling bug, observed on 2026-12-18.

With `/Applications/BrainMap.app` running, `take_screenshot` sent over the isolated instance's socket (`/tmp/brainmap-mcp-isolated.sock`) returned an image of the installed app's window, showing a note from the user's own workspace, while `execute_js` on the same socket ran in the isolated instance (`location.href` was `http://localhost:1520/` and its DOM had the Settings modal open). Both windows are titled "BrainMap", so the plugin most likely picks the window by title or app name rather than by its own process.

Consequences: visual checks in the isolated instance silently look at the wrong app, and a screenshot can leak the user's notes into test artifacts.

Workaround used: find the isolated process (`pgrep -fl "target/debug/brainmap-app"`), read its window number with `CGWindowListCopyWindowInfo` (a short Swift script filtering `kCGWindowOwnerPID` and layer 0), and capture it with `screencapture -x -o -l <window number>`.

Fix options: make the plugin capture its own `WebviewWindow` (by native handle or PID), or give the isolated instance a distinct window title. Document the gotcha in `tests/e2e/README.md` § Gotchas and in `.claude/playbooks/tauri-mcp/01-basics.md` either way.
