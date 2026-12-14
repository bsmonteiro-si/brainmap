# Watcher hidden-path rule uses the absolute path and disagrees with the walkers

`watcher.rs` drops an event when the path string contains `"/."`. Two problems:

1. The test is on the absolute path. A workspace that lives under any dot-directory (for example `~/.notes/ws`, or a `TempDir`, whose name starts with `.tmp`) receives no watcher events at all.
2. The walkers do not hide dot-directories: `scan_md_files` and `walk_workspace` list `.claude/`, `.obsidian/` and the like (only the `ignore_dirs` names and `.brainmap` are skipped). Those files show in the tree and the graph but never update live.

## Decide

Either make the rule relative to the workspace root and keep hiding dot-directories from events only, or hide dot-directories everywhere (then `.claude/`'s 2,180 `.md` files stop being read on every open of the dissertation workspace), or show and watch them. The second option changes what users see and needs a decision.
