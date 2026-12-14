# Root cause of the dissertation workspace's corrupt `index.db` is unknown

On 2026-12-13 `dissertacao-mestrado/.brainmap/index.db` failed with `database disk image is malformed`. Facts:

- File mtime 2026-06-06 23:29:39 local, the last second of app log activity for that workspace (watcher warnings until 02:29:40Z). An 18.8 MB `index.db-wal` and an `index.db-shm` with the same date sat next to the 4.3 MB database.
- Three symlinks into a OneDrive folder (`literature`, `repos`, `original-conversations`) were created the same day, and the project has a `drive-sync.sh`.
- The first `Workspace::open` on 2026-12-13 reported the error and removed the WAL and SHM on close without changing the database file, which SQLite does only when the WAL holds nothing left to checkpoint.
- A copy of the database as found is at `~/.brainmap/large-workspace-perf-2026-12-13/dissertacao-index.db.corrupt`. The WAL was not preserved.

Open now recreates a corrupt index, so the symptom is handled. Unknown: whether the app was killed mid-checkpoint, whether a sync tool replaced one of the files, or whether two processes wrote without WAL coordination. If it recurs, copy all three files before opening.
