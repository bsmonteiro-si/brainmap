# Opening a CRLF file calls `onChange` at mount

Observed 2026-12-15 by the code reviewer of the LaTeX editor work, in a scratch test of `MarkdownEditor`. Not reproduced in the running app.

CodeMirror normalizes line endings, so for a file with CRLF line endings the document text differs from the `content` prop. The content-sync effect in `MarkdownEditor.tsx` (`if (currentDoc !== content) view.dispatch({ changes: ... })`) then replaces the whole document right after mount, and the update listener calls `onChange`. The file is marked dirty without an edit, and saving it would rewrite it with LF endings. It happens for every raw file type and for notes, and predates the LaTeX work.

## Proposal

Compare after normalizing line endings, or tag the sync dispatch with an annotation the update listener skips. Decide separately whether the editor should preserve CRLF on save.
