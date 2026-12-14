# Workspace open reads every `.md` file in full

`Workspace::load_from_root` passes every `.md` found by `scan_md_files` to `parser::parse_file`, which reads the whole file before checking for frontmatter. On the dissertation workspace that is 3,945 files after the ignore list, of which 311 are notes; 2,180 are Claude transcripts under `.claude/`.

## Measured

- Warm disk: the whole open takes 0.9 s in a release CLI.
- Cold, with `literature/` (1,214 `.md`) on a OneDrive on-demand folder: one run took 270 s with `user 0.23 s`, the log showing the parse loop inside `literature/` for the whole time (2026-12-13).
- Reproduced on 2026-12-14, first open after a reboot: `open_workspace called` to `workspace opened` took 89 s in the app, again spent in the parse loop over `literature/` (about 73 ms per file). The walk and the `canonicalize` of every `.md` finished within the first second, so metadata is cheap when cold and reads are not. Reading the same 1,214 files again right after took 0.12 s.
- Of the 311 notes, 43 are under `literature/`, 253 under `dissertation-notes/`, 14 under `.claude/`. So 1,171 of the 1,214 slow reads were of files that are not notes.
- Every open after a reboot (or after OneDrive frees the files) pays this. It is the largest remaining cost of opening this workspace.

## Ideas

- Parse on several threads: the reads are independent and wait-bound in the cold case. Dropped from the 2026-12 change because no gain could be measured on warm disks.
- Read only the first bytes to test for `---` before reading the rest. Does not help placeholders, where any read hydrates the file.
- Persist a negative cache (path, mtime, size) of files that are not notes, so they are not read again. `stat` does not hydrate a placeholder and is fast when cold. On this workspace it would cut the cold reads in `literature/` from 1,214 to 43. Cache only the "does not start with `---`" outcome, never a read or YAML error, and keep it outside the tables `Index::rebuild` clears. This is the recommended next step; combine it with threads for the remaining reads.

## Related defects seen on the way

- `parser::parse_file` maps every read error to `FileNotFound` (`crates/core/src/parser.rs:45`), so a transient cloud read failure silently drops a note from the graph.
- Each non-note `.md` produces one WARN line (`note parse failed`) on every open: 3,634 lines per open on this workspace, about 1 MB of log.
