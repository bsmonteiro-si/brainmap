# Other editor widgets still treat a restored cursor as placed by the user

Found on 2026-12-24 by the code review of the table fixes; read from the code, not observed in the running app.

`markdownDecoField` ignores the restored cursor until the user places it or edits (`cursorActive`), so a table renders when its file opens. The mermaid, callout and image fields do not: the element the remembered cursor is in opens as source. On an image line the URL is dimmed while the preview is missing.

Any unannotated document change also sets `cursorActive`. Clicking "Format Table" on a table that holds the remembered cursor, or a checkbox elsewhere, turns that table raw.

## Proposal

Move `cursorActive` into its own state field that all cursor-aware decorations read, and decide there which transactions count as the user placing the cursor.
