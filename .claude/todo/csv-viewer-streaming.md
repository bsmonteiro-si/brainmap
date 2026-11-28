# CSV viewer — streaming for files > 50 MB

`handle_read_csv_file` caps at `MAX_CSV_FILE_SIZE_BYTES = 50 * 1024 * 1024` so a single IPC string allocation stays bounded. Above that, the handler rejects with `CSV_FILE_TOO_LARGE`.

## Proposal

Stream the file in chunks via a new Tauri command (e.g. `read_csv_chunk(path, offset, len)`), feed chunks into PapaParse's `chunk:` callback so rows stream into the UI before the full file is loaded. The Data view can render partial results while parsing continues.

## Why deferred

Requires non-trivial chunk-boundary handling (CSV rows can span chunk boundaries, quoted multi-line fields complicate things) and a new IPC protocol. 50 MB already covers the motivating files in `Dados do Pasquini/` (17 MB prometheus, 2.6-2.7 MB per-sample). Anything above 50 MB is legitimately better opened in a dedicated tool (Excel, DuckDB, Pandas notebook).

## Notes

- This supersedes the older `.claude/todo/csv-table-viewer.md` which was originally scoped to "virtualized viewer for CSV". That viewer shipped; only the streaming piece remains.
