# CSV table viewer (SUPERSEDED)

Delivered by the CSV viewer feature: dedicated `"csv"` tab kind, `CsvViewer` component with Text/Data toggle, PapaParse worker-mode parsing, virtualized table via `@tanstack/react-virtual`, per-column sort and filter, sticky header, first-row-is-header toggle, 50 MB cap with `CSV_FILE_TOO_LARGE` placeholder.

Remaining follow-ups tracked in:
- `csv-viewer-streaming.md` (files > 50 MB)
- `csv-viewer-resizable-columns.md` (drag-to-resize)
- `csv-viewer-global-find.md` (Cmd+F)
- `csv-viewer-column-virtualization.md` (100+ column CSVs)
