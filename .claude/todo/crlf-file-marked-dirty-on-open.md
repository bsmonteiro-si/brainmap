# Saving a CRLF file rewrites it with LF line endings

CodeMirror holds documents with LF line endings, so the first edit of a CRLF file saves the whole file with LF. Opening the file no longer marks it dirty (fixed on 2026-12-24 with `syncContent` in `contentSync.ts`), but an edit still changes every line on disk.

## Proposal

Decide whether the editor should preserve CRLF on save. If so, detect the line ending on load and restore it in the save path.
