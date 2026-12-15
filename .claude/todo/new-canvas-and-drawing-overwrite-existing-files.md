# "New Canvas" and "New Drawing" overwrite an existing file

Observed 2026-12-15 by the code reviewer of the "New LaTeX" item. Not reproduced in the running app; read from the code.

`CreateNoteDialog.tsx` creates a canvas or a drawing with `api.writePlainFile(finalPath, <empty content>)`. `handle_write_plain_file` has no existence check, so typing the name of an existing `.canvas` or `.excalidraw` file in the dialog replaces it with an empty one. The menu proposes a free `Untitled-N` name, so this needs the user to type an existing name, but nothing warns them and the old content is gone.

The LaTeX and plain-file kinds use `api.createPlainFile`, which fails with `File already exists`.

## Proposal

Use `createPlainFile` for canvas and drawing creation too, and show its error in the dialog. Check the other caller, `CanvasPanel.tsx`, which opens the same dialog for a new canvas.
