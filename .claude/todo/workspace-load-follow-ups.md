# Workspace load follow-ups

Left out of the change that added the non-note cache and the read-failure banner (2026-12-28). How it works: `docs/06-architecture.md` § Workspace load.

- `refresh_workspace` holds the slot lock during the whole load, so a refresh that has to read changed files from a slow cloud folder blocks every synchronous command. "Try again" does not have this problem for files, because it reads before taking the lock.
- `Workspace::reload_file` keeps the old note in memory when a file becomes invalid YAML outside the app, and the next save overwrites the file. Marking it as a read failure is not enough: `write_raw_note` would then refuse the edit that fixes the YAML.
- A `read-failures-changed` event built just before a retry ends can arrive after the retry's response and show files that were already read. The next event or refresh corrects it.
- Reads of notes are sequential. With the cache only the notes are read on open (352 of 4,054 files on the dissertation workspace), so threads would help only when many notes are cloud-only. Measure before adding them.
- `scan_md_files` logs one WARN per broken symlink on every open, hundreds of lines on the dissertation workspace.
- No component test covers a move in `FileTreePanel` after a refused save, nor the event subscription in `App.tsx` (the E2E spec `read-failures.spec.ts` covers `read-failures-changed`).
- Text typed between confirming that a segment closes and the next segment appearing is lost, normally a window of milliseconds (`closeSegment` in `workspaceStore.ts`).
