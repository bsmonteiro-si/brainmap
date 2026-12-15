# LaTeX build follow-ups

Left out of the first version of "Build PDF" (2026-12-14). Design: `docs/06-architecture.md` § LaTeX builds.

- Auxiliary files (`.aux`, `.log`, `.fls`, `.fdb_latexmk`, `.toc`, `.out`) are written beside the root document and show up in the Files panel. Options: hide these extensions in the tree, or a build directory. A directory outside the source tree needs the subdirectories mirrored, because `latexmk -auxdir` fails on `\include{sections/one}` otherwise.
- `latexmkrc` files are ignored (`-norc`). An opt-in setting could honor them; it then has to handle `$out_dir`, `$jobname`, `$pdf_mode` and the preview modes, each of which broke the build in review experiments.
- `.tex` files open in the plain raw editor with no LaTeX syntax highlighting. `@codemirror/legacy-modes/mode/stex` is the usual CodeMirror 6 mode.
- A build cannot be cancelled from the UI and its output is not shown. Only the first error reaches the toast; the rest is in `<root>.log`.
- Only the editor's own buffer is saved before a build. A dirty `.tex` file in a background tab is built from its content on disk.
- A PDF that is open in a BrainMap tab is not reloaded after a build.
- The engine heuristics read the root file only. A preamble kept in an `\input` file needs a `% !TEX program` comment.
- Root discovery looks at siblings only. A section file in a subdirectory of the root's directory needs a `% !TEX root` comment; scanning parent directories for a root that `\input`s the file would remove that.
- After a killed build, `sweep_aux_files` deletes every `.aux` modified since the build started within three directory levels, including one that belongs to another document being built at that moment. Reading the `OUTPUT` lines of `<root>.fls` before `latexmk -c` removes it would make the sweep exact.
- `handle_write_plain_file` writes with `std::fs::write` (truncate, then write). A save that lands while latexmk is reading the same source can hand it a cut-off file; with `-halt-on-error` that build fails. Writing to a temporary file and renaming would fix it for every reader, not only for builds.
- A failed build's message is a toast: ten seconds, not selectable, clipped at 400 characters. `TEX_ENGINE_NOT_FOUND` carries an install command the user may want to copy; it is in the log file only.
- Windows: the code has `cfg` branches (`latexmk.exe`, no process group) that have never been compiled or run.
- The home screen (`SegmentPicker`, `App.tsx`) renders neither `UndoToast` nor `TexBuildIndicator`. A build that ends after the last workspace was closed shows its result only when the next workspace opens. The toast part predates the build feature.
- `TexBuildIndicator` sits in the bottom-right corner for the length of a build. It may cover the canvas minimap and the last lines of the editor there; not checked in the app with a canvas open.
- Building a document runs what the document says: latexmk passes names from the document (a `\bibliography{...}` argument, for one) to helper programs through `sh`, so a hostile `.tex` file can run a command when it is built (`docs/06-architecture.md` § Threat model). Decide whether the first build in a workspace should ask for confirmation, or whether builds should run inside a sandbox (`sandbox-exec` with write access limited to the root's directory).
- The `RunEvent::Exit` hook that kills running builds when the app quits has not been exercised in a running app; `TexBuildRegistry::kill_all` is tested on its own.
- "Build PDF" fails on a root whose file name has two consecutive spaces (TeX collapses them and reports `! I can't find file` with a single space, exit code 12), and on one whose name starts with a dot (`I can't write on file '.draft.aux'`, exit code 12). Found on 2026-12-15 by the reviewers of the "New LaTeX" item; present since `44c247c`. `check_root_name` could refuse both with a readable message. The create dialog already refuses a leading dot.
- "New LaTeX" always writes the same `article` skeleton with the title "Untitled". Templates, or a title taken from the file name when it is safe to typeset, are possible refinements.
