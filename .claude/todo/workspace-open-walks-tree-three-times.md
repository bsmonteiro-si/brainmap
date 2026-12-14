# Workspace open walks the tree three times in the app

On open, `walk_workspace` runs for `build_symlink_rewrite_map` (watcher), `list_workspace_files` and `list_workspace_symlinks`, and `scan_md_files` walks a fourth time in core. The two list commands are synchronous Tauri commands that walk while holding the slot lock (`commands.rs`, `with_active`), so any other command for that workspace waits.

In the isolated dev build on the dissertation workspace (39,853 files after ignore) the frontend waited about 1.5 s between `workspace opened` and `topology loaded`.

## Proposal

One command that returns `{ files, symlinks }` from a single walk, run outside the slot lock (clone root and `DirIgnore` first), and reuse that walk for the watcher's symlink map.

## Why deferred

New bridge method and contract tests; the gain was not measured in a release build.
