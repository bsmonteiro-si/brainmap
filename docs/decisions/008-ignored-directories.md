# Ignored Directories by Name
**Date:** 2026-12-13 | **Status:** accepted

## Context
A workspace can be a whole project folder, not only a folder of notes. One real workspace held 140,169 files, of which about 100,000 sat in `.venv`, `site-packages`, `__pycache__` and `.git`, and only about 300 were notes. Every one of those paths was walked four times on open, sent to the frontend, and merged into the file tree, which was rebuilt (0.5 s) on every file-change event. Opening took over 8 s and a running experiment that wrote logs froze the UI.

## Decision
Discovery skips directories whose name is in an ignore list, at any depth. The list is a built-in set of names that only tools produce (`DEFAULT_IGNORED_DIRS` in `crates/core/src/config.rs`) plus the names in the optional `ignore_dirs` key of `.brainmap/config.yaml`, minus the names in the optional `unignore_dirs` key. One type, `DirIgnore`, carries the rule to the three places that discover files: the graph scan (`scan_md_files`), the file tree walk (`walk_workspace`), and the watcher. `Workspace` rejects creating or moving anything into an ignored directory.

## Alternatives Considered
- **Honor `.gitignore`:** Rejected. Users ignore from git exactly the things they want to browse here: experiment outputs, datasets, PDFs kept on a cloud drive. In the workspace above, `.gitignore` covered the CSV inputs and the whole literature folder.
- **Hide every dot-directory:** Rejected for now. It would also hide `.claude/`, `.obsidian/` and similar folders that users open on purpose. The watcher already drops events under hidden paths, which is an inconsistency recorded in `.claude/todo/`.
- **Lazy per-directory listing (children fetched on expand):** The only design whose cost does not grow with workspace size, and what IDEs do. Deferred: `workspaceFiles` is a flat list consumed by the file tree, the Move dialog, canvas pickers and existence checks, so it is a redesign, and it does nothing for the graph scan. Recorded in `.claude/todo/`.
- **Replace-style config key (the listed names are the whole list):** Rejected. Adding one name would force copying every default, and forgetting them would silently bring back `.venv`.
- **Negation inside `ignore_dirs` (`!venv`, as in `.gitignore`):** Implemented first and dropped in review. A bare `!venv` is a YAML tag and deserializes as an empty string, so the negation vanished unless the entry was quoted; reading entries through `serde_yaml::Value` to recover the tag normalized number-like names (`3.10` became `3.1`). A second key needs no special parsing.
- **Detect cache directories by `CACHEDIR.TAG`:** Covers Cargo `target` without a name, but costs a stat per directory and adds a second mechanism. Not needed yet.

## Consequences
- `target`, `build` and `dist` are not defaults, because they are plausible names for note folders. Projects that need them add them to `ignore_dirs`.
- Files in ignored directories are invisible to the graph, search, file tree and watcher, but still exist: deleting a folder deletes them too, and importing a folder copies them. The delete dialog says so.
- A canvas file node that points into an ignored directory shows as missing.
- Every new walker that feeds discovery must take a `DirIgnore`. A walker that skips this makes the tree and the graph disagree.
- A binary built before this change drops the `ignore_dirs` and `unignore_dirs` keys when it rewrites `config.yaml`.
- Matching is case-sensitive, but macOS volumes usually are not: a destination spelled `Node_Modules/x.md` passes the write guard and lands in an existing `node_modules/`, where the scan will not find it. Not handled.
