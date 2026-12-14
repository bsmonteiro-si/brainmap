# Directory-level changes on disk never update the file list

The watcher forwards an event only when the path is a file or no longer exists (`watcher.rs`, the `is_file() || !exists()` test). A directory that is created with content, moved in, or renamed arrives as an event for the directory path, which is skipped, so the files under it never reach `workspaceFiles`. A directory that is removed arrives as one "removed" path for the directory itself, which matches no listed file, so its files stay in the tree until the next reload.

Reported by the frontend code review on 2026-12-14; the behavior is the same at `HEAD` (`25101d6`). Not reproduced in the app.

## Proposal

On a directory event, walk that directory (with the workspace `DirIgnore`) and emit its files as added, and on a removed path emit every listed path under that prefix as removed (the frontend can do the prefix removal itself).
