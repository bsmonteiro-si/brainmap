# BrainMap Changelog

Feature history moved from CLAUDE.md. Organized by phase and feature area.

## Single-Line Header

- The macOS title bar, the segment tabs and the header are now one row: window buttons, segment tabs, refresh and settings. The free space of the row moves the window, and a double click on it zooms the window.
- Segment tabs are filled pills with a colored monogram. File tabs are smaller, without boxes, and the active one has an underline in the color of its file kind. The active segment tab opens the menu with the paths and the ways to add a segment.
- A status bar at the bottom shows the note and link counts, the path of the open note and its word count.
- The "Header layout" setting is gone, since the three layouts differed in the place of the segment name. The header font settings still apply.
- Fixed: with the interface zoom above 100% the bottom of the window was cut off, and below 100% it stayed empty.
- How it works: `docs/06-architecture.md` § Header and window buttons.

## Segment Tabs

- Open segments show as tabs at the top of the window. A click switches, the close button or a middle click closes, dragging reorders, and `+` opens another folder. `Cmd+Shift+[` and `Cmd+Shift+]` go to the previous and the next tab.
- A segment that is loading has its tab from the start, marked "Opening…". Clicking the tab of the current segment during a load keeps it on screen, and closing the tab of a loading segment cancels it.
- The app starts with the tabs of the last session. Only the segment used last is loaded; the others load when their tab is clicked. The file tabs inside a segment are not restored.
- Opening a segment whose folder no longer exists shows an error. Before, the folder was created again, empty. The "Create Folder as Segment" forms still create it.
- Fixed: a canvas or drawing edited less than 1.5 s before a segment switch was saved into the other segment, over a file with the same path. Drawings are now saved before the switch, and a drawing that cannot be saved keeps its segment on screen.
- Fixed: an edit to a canvas or drawing made while a slow save was running stayed unsaved until the next edit.
- Fixed: two segments with the same canvas, drawing, PDF, image, video or CSV path open showed the file of the first one in both.
- Fixed: closing a segment dropped the text of its untitled tabs without asking.
- How it works: `docs/06-architecture.md` § Segment tabs.

## Editor: Em Dashes

- `--` shows as an em dash in the edit view, in tables and in the preview. The dash is as wide as the text is high also with a monospaced font, which would fit it in one column. An em dash already in the text has the same width, except in code and in the source of a table, where the columns line up. The file keeps the two hyphens, and the edit view shows them on the cursor's line, as with the arrows.
- Code, link addresses, math, command options such as `--flag`, paths and anchors stay as written. The rule is in `utils/emDash.ts`, shared by the three views.

## Editor: Find and Replace Bar

- Find now opens as a bar across the top of the editor, with a wide field, instead of a row of small controls at the bottom. `Cmd+F` opens find and `Cmd+R` opens find with replace; the arrow on the left shows or hides replace.
- The bar shows the position and the number of matches ("3 of 12"), goes to the first match while you type, and says when nothing is found or an expression is invalid.
- Match case, whole word and regular expression are toggles inside the field, also on `Option+Cmd+C`, `W` and `R`. Without regular expression the text is taken as it is, so LaTeX commands such as `\theta` and `\nabla` are found and written correctly; before, `\t`, `\n` and `\r` meant special characters. `Enter` and `Shift+Enter` go to the next and the previous match. In the replace field, `Enter` replaces one match and `Cmd+Enter` replaces all. `Cmd+Z` in the bar undoes a replace.
- Matches use the theme's highlight color, and the current one has an outline. The "all" button is gone: it selected a single match, because the editor has one cursor. How it works: `cmFindReplace.ts`.

## Note Types: Summary In, Index, Argument and Project Out

- New `summary` type, with the list icon in teal that `index` had.
- `index`, `argument` and `project` are no longer offered. Notes that use them open and save as before, with the default icon and color.
- The app no longer picks an `index` note as the graph's home on open. "Set as Home Note" works as before.

## Opening Workspaces in Cloud Folders

- Opening a workspace no longer reads `.md` files already known not to be notes. On a workspace with 4,054 `.md` files, the second open reads 352. In a OneDrive folder with on-demand files, where each read can be a download, an open had taken up to 270 s.
- Files that cannot be read are listed in a banner with the reason and a "Try again" button. Before, their notes disappeared from the graph with only a line in the log. A note that changed on disk and cannot be read keeps the version loaded before.
- A file that could not be read is never overwritten, and creating or moving a note no longer replaces an existing file that is not a note.
- Opening another segment while one loads no longer starts a second load or replaces the segment on screen when the first load ends. The home screen keeps showing "Opening...", and the current segment stays usable meanwhile.
- A failed save now says why, and closing the tab or the segment stops instead of dropping the edits.
- How it works: `docs/06-architecture.md` § Workspace load.

## Fixes: Reordering Tabs

- Dragging a tab reorders the tabs again. Before, the app took the drag for a file coming from Finder and showed the import overlay. A line marks where the tab will land, on the right side of the target when moving right; dropping in the empty part of the bar moves the tab to the end, and Escape cancels.
- The import overlay no longer appears for drags that carry no files, such as selected text.
- How it works: `docs/06-architecture.md` § Tauri WebView Constraints.

## Fixes: Mermaid Height Setting and the Quality Gate

- Fixed: changing Settings › Formatting › Mermaid diagrams › Max height now resizes the diagrams already on screen. Before, only diagrams rendered afterwards used the new height.
- `./scripts/check.sh` passes again from start to end: the Rust workspace is formatted and free of clippy warnings, and the frontend has no type errors.
- E2E specs no longer depend on the test window being visible. How it works: `tests/e2e/README.md` § Gotchas.

## Editor: Checkboxes in Tables and Column Wrapping

- A table cell that holds only a box, `[ ]`/`[x]` or a symbol such as `◻`, `☐`, `⬜`, `☑` and `✅`, shows as a checkbox in the edit view, and a click anywhere in the cell toggles it. The file keeps the symbols it already uses: the opposite one is taken from the same table, then from the rest of the document. A table that also has `❌` cells is a yes/no comparison and stays text. The preview shows the symbols as before.
- Fixed: in the edit view, a short column next to long ones shrank until its words broke in the middle ("St / at / us"). Columns now wrap between words, as in the preview, and a table with a long unbreakable word scrolls sideways on its own.
- How it works: `docs/extension-guides/add-cm-preview-widget.md` § Pitfalls.

## Fixes: Tables While Saving and When a File Opens

- Auto-save after editing a table no longer moves the cursor and the view to the start of the file. The save formats the table, and the editor now applies only the resulting spacing changes instead of replacing the whole document.
- Tables render as soon as a file opens. Before, a table past the first 3,000 characters stayed raw until a click, and so did the table the remembered cursor was in. A table now shows its source only once the user places the cursor in it or edits.
- Loading saved or external content into the editor no longer counts as an edit, so a formatted table is not saved twice and a file with CRLF line endings is not marked dirty when it opens.
- How it works: `docs/06-architecture.md` § Buffer ownership and `docs/extension-guides/add-cm-preview-widget.md` § Pitfalls.

## Fixes: Scroll Position per Tab and Citations in Tables

- Switching back to a tab shows the note where it was left, in the edit view and in the preview. Before, the edit view and the preview reopened at the top (an untitled tab's preview kept the previous untitled tab's offset). The edit view records the line at the top of the view, not a pixel offset, so tables, images and diagrams above it no longer shift where it lands. The raw view still opens at the top. How it works: `docs/06-architecture.md` § Buffer ownership.
- Inline citations (`[!math ...]`, `[!source ...]`, `[!example ...]`, `[!attention ...]`) render inside tables in the edit view, as they do outside tables. The preview already rendered them.
- Fixed: a citation whose content also occurs in its tag, such as `[!source s]`, hid part of its text in the edit view.

## Performance: Typing and Saving in Large Workspaces

- Typing in a note no longer re-renders the hidden Markdown preview on every keystroke. On a 15 KB note in a workspace with 62,000 files, a keystroke went from 142 ms (median) to 5 ms.
- Auto-save no longer freezes the window. A save that changes only the body leaves the graph store untouched, where before it replaced the node map, the edge list and the file list and blocked the main thread for about 2.7 s on the same workspace. A title change now costs under 100 ms while the Files tab shows.
- The graph view no longer rebuilds and re-lays out while its tab is hidden; it catches up once when shown. A rebuild while the graph is visible still takes about 2 s on that workspace.
- The Move dialog no longer derives its folder list while closed.
- How it works: `docs/06-architecture.md` § File Watcher, "Applying events in the frontend" and "Hidden views".

## Editor: Collapsible Title Area and Double-Click on a Tab

- A button in the editor header (next to ⤢, or after the PDF toolbar) hides the title area above a note: the title with its type pill, the tags, status and source, and the Edit Metadata bar. Only the row of view controls stays, so more of the note fits. The same button shows them again. The choice is remembered and applies to every note, untitled tab, text file and PDF; Settings › Editor › Behavior has it as "Hide title area".
- Double-clicking a tab toggles editor focus mode, the same as the ⤢ button, for every kind of tab. A double-click on the tab's close button, or right after closing a tab, is ignored.
- How it works: `docs/10-ux-improvements.md` § Improvement 2.

## Settings: Redesigned Modal

- Settings opens on an overview: four quick toggles (line numbers, line wrapping, spell check, canvas minimap) and an illustrated tile per area with its number of settings.
- Each area has a sidebar entry with a colored icon, and its settings are grouped in cards. Checkboxes became switches, short choices became button groups (Excalidraw and canvas themes, indent size, bold weight, bullet style, canvas background, edge style, card and group border styles), arrow types became chips, and the theme is picked from a gallery of miniatures drawn in each theme's own colors.
- The Editor and Formatting areas show a live preview of a note, rendered by the editor's own extensions, that follows font, size, code theme, bullets, arrows, citation styles and emphasis tints as they change.
- A search field (⌘F) finds any of the 76 settings by name, card, area or keyword, word by word ("sticky color"), and jumps to it.
- The modal takes focus when it opens and keeps it: Tab stays inside it, keys pressed in it no longer reach the editor or the canvas behind it, Escape clears the search before closing, and ⌘Z in the search field no longer undoes a file operation.
- The modal is larger by default (1080 × 720, capped at 94% of the window and adjusted for UI zoom). A saved size smaller than 760 × 480, such as the old modal's default, is ignored until the modal is resized again.
- Fixed: a Light panel theme override reset the interface and editor fonts in that panel to their defaults.
- Code Theme moved from General to Editor. How it is built: `docs/06-architecture.md` § Settings modal.

## Editor: Hanging Indent for List Items

- In the markdown editor, the wrapped rows of a list item start under the item's text and no longer at the left edge, at every nesting depth. This covers bullets, ordered items (`1.`, `1)`, and the `a.` and `iv.` markers that Tab produces) and task items, with spaces or tabs as indentation, and list lines inside callouts.
- Items marked `a.` or `iv.` now also have the line height of the other list lines. They were left out of list spacing before.
- The widths are measured in the editor font at the zoomed size, so items align in proportional fonts and under UI zoom (checked from 70% to 200%), and again after a bundled font finishes loading. A task line is indented by its checkbox, also while the cursor is on it and the typed `- [ ]` is shown.
- Leading whitespace beyond 32 columns does not add to the indent.
- How it works and how to check it: `docs/06-architecture.md` § Markdown list lines.
- Not covered: continuation paragraphs indented under an item and list items inside a blockquote still wrap to the left edge (`.claude/todo/list-hanging-indent-gaps.md`).

## LaTeX: Editor Support, Stage 3 (Checking and Navigating)

- Structural problems are underlined in `.tex` files, with the message on hover: a `\begin` without its `\end` and the reverse, a brace that is never closed or closes nothing (errors), a `\label` defined twice, and a `\ref` to a label that does not exist (warnings). References are checked only in a document that has `\documentclass`, reads no other file and defines no macro that makes labels; a `label=` option (listings, tcolorbox, thmtools) counts as a label.
- Environments the document defines as verbatim (`\lstnewenvironment`, `\DefineVerbatimEnvironment`, `\newminted`, `\newtcblisting`) and `tcblisting` are read and colored as code, so braces in them are not reported.
- Cmd+click on the argument of `\input`, `\include` or `\subfile` opens that file in a tab; on a `\ref`, `\eqref`, `\cref` or similar it jumps to the label.
- With the cursor in a `\begin{...}` or an `\end{...}`, both ends of the environment are highlighted.
- Resting the pointer on a formula shows it typeset (KaTeX), using the document's own simple macros.
- A build marker in the gutter on the `\begin{document}` line runs Build PDF.
- New direct dependency: `@codemirror/lint` (already installed as a dependency of the CodeMirror packages).

## LaTeX: Editor Support, Stage 2 (Typing)

- `$` opens a pair with the cursor inside, steps over the `$` that closes the math the cursor is in, and wraps a selection. Math that wraps onto the next line of the paragraph is still seen as open, so its closing `$` is a single sign. After a backslash (`R\$ 50`) or inside a comment or verbatim, `$` is a plain character. Backspace inside an empty `$$` pair removes both signs.
- A brace, bracket or parenthesis typed right after a backslash is not paired, so `\{` stays `\{`. A backtick is not paired in LaTeX files, since it opens a quote. A `}` typed in front of a `}` steps over it when every brace in the document has its partner, except in comments and verbatim.
- Enter after `\begin{name}` and its arguments adds the matching `\end{name}` and puts the cursor on an indented line between them, also for an environment nested in one of the same name. In a verbatim environment the line is not indented. Nothing is added when the environment is already closed, and `\begin{document}` is closed only when nothing follows it.
- In `itemize`, `enumerate` and `description`, Enter at the end of an `\item` line that has text starts the next `\item`; Enter on the empty `\item` that this left behind removes it. An `\item` typed by hand or one with only a label is left alone. Shift+Enter is always a plain newline.
- Completion: commands (a built-in list plus the ones the document defines, with braces and tab stops for those that take arguments, and a last tab stop after the braces), environment names inside `\begin{}` and `\end{}` (the open one first for `\end{}`), the document's labels inside reference commands, its `\bibitem` keys inside citations, and the workspace's `.tex` files inside `\input{}` and `\include{}`. Labels and citation keys come from the open file only. Accepting an option with the cursor inside an existing command or name replaces the whole of it.
- The completion popup opens without a selected option: Enter keeps its meaning in the document until an option is chosen with the arrow keys, and Tab takes the first one. It closes once a command that takes no arguments, or a name, is typed in full, unless that word is also the beginning of another option (`\in` and `\int`).
- These apply to `.tex` files that are not read-only; `.sty` and `.cls` keep the reading features only.
- `.tex`, `.sty` and `.cls` files have their own icon (a teal Σ) in the Files panel and on tabs.

## LaTeX: Editor Support, Stage 1 (Reading)

`.tex` files used to open as plain uncolored text. Modeled on what the TeXiFy plugin shows in IntelliJ, in three stages; this is the first.

- Syntax highlighting for `.tex`, `.sty` and `.cls`: commands, braces, comments, math (also inside `equation`, `align` and the other math environments), and the names in `\begin{}`, `\label{}`, `\ref{}`, `\cite{}`, `\usepackage{}`. Colors come from the code theme chosen in Settings. Verbatim content, `\verb`, the argument of `\url{}` and everything after `\end{document}` are shown as inert text.
- The arguments of `\textbf`, `\textit`, `\emph`, `\underline` and `\texttt` and the titles of sections are shown bold, italic, underlined or monospaced.
- The matching brace of the one next to the cursor is highlighted.
- Environments, sections and the preamble fold, from a fold gutter or with the fold keys. Cmd+/ toggles `%` comments.
- The header of a `.tex` file has a "Build PDF" button and an outline of its sections.
- The tokenizer is the app's own (`cmLatexLanguage.ts`). CodeMirror's ready-made LaTeX mode marks valid LaTeX as errors under most code themes.
- Checked against 458 local `.tex` files: no false structural problem, and under 1 ms to scan the largest (618,000 characters) in the app's WebView.
- Design: `docs/06-architecture.md` § LaTeX editor support.

## LaTeX: Build PDF from the Files Panel

- "New LaTeX at Root" and "New LaTeX Here" in the Files panel context menu create a `.tex` file, next to the items for notes, drawings and canvases. The file starts as a complete `article` document with a title, so "Build PDF" works on it at once. An existing file is never overwritten, and a name that could not be built (a backtick, `$`, `%`, `~`, `"`, a backslash, a control character, a leading dot) is rejected in the dialog. Creating a second root document in a folder makes "Build PDF" on the section files there fail with a message that lists the candidates, because it looks for exactly one; a `% !TEX root` comment in the section file settles it.
- Right-clicking a `.tex` file in the Files panel offers "Build PDF". The app compiles the document with the locally installed `latexmk` and opens the PDF in the system's default application. When the build ends, a toast shows the engine and the time taken, or the first TeX error with its file and line.
- The build runs in the folder of the root document, so the PDF and the auxiliary files (`.aux`, `.log`, `.fls`, `.fdb_latexmk`, `.toc`) are written beside it and later builds are incremental.
- The root document is the file itself when it has `\documentclass`. A section file builds the only sibling `.tex` file that has one, or the file named by a `% !TEX root = ../main.tex` comment.
- The engine is `pdflatex` unless the root says otherwise: a `% !TEX program = lualatex` comment, or a preamble that uses `\directlua`, `luaotfload`, `fontspec` and similar packages (LuaLaTeX), or `xeCJK` (XeLaTeX).
- latexmk is looked up on `PATH` and in `/Library/TeX/texbin`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/texbin` and `/usr/bin`, because a macOS app started from Finder does not see the shell `PATH`. It runs with `-norc`: no `latexmkrc` is read.
- A build is stopped after 10 minutes, and when the app quits. In both cases the unfinished PDF and the auxiliary files it was writing are removed, because a truncated `.aux` fails every later build.
- A root file whose name contains a backtick, `$`, `%`, `~`, `"` or a backslash is refused. latexmk passes the name to a shell, and a backtick in it would run a command.
- An unsaved `.tex`, `.bib`, `.sty` or `.cls` file in the editor is saved before the build starts.
- While a build runs, an indicator in the bottom-right corner names the document (`TexBuildIndicator`, `texBuildStore`). It is app-wide and survives segment switches.
- Toasts can now have their own lifetime (`showAppToast` in `undoStore.ts`); existing toasts keep three seconds. A failed build's toast stays for ten.
- New command `build_tex_pdf`, new module `crates/app/src-tauri/src/tex_build.rs`. Design and error codes: `docs/06-architecture.md` § LaTeX builds.

## Large Workspaces: Ignored Directories, Batched File Events, Self-Healing Index

Measured on a 140,169-file workspace (21 GB, about 300 notes) that froze the app and, with a corrupt `index.db`, no longer opened at all.

- **Ignored directories**: discovery no longer descends into `.git`, `.hg`, `.svn`, `node_modules`, `.venv`, `venv`, `site-packages`, `__pycache__`, `.mypy_cache`, `.pytest_cache`, `.ruff_cache` or `.tox`, at any depth. Their contents are absent from the graph, search, the file tree and watcher events. The new optional `ignore_dirs` key in `.brainmap/config.yaml` adds names, and `unignore_dirs` takes names out of the list. On the test workspace the file list went from 140,169 to 39,853 paths and no note was lost. **Behavior change**: a note stored inside a directory with one of these names is no longer part of the graph; list the name under `unignore_dirs` to bring it back.
- **Write guards**: creating, importing, converting, duplicating or moving a note, file or folder into an ignored directory is rejected before anything is written, because it would vanish on the next open. Saving a file that already exists there still works. Deleting a folder still deletes ignored directories inside it, and the delete dialog now says so.
- **Self-healing index**: a corrupt `index.db` is deleted and recreated on open; if the file cannot be used, the session runs on an in-memory index. Before this, `database disk image is malformed` blocked opening until the file was deleted by hand.
- **Batched file events**: the watcher emits one `files-changed` event per debounce batch for non-markdown files, where it used to emit one per file. A modification of an already listed file no longer changes the store, so it no longer rebuilds the file tree. Before, each such event rebuilt the tree over the whole list (488 ms for 140,169 paths).
- **Cheaper tree build**: `buildTree` looks up a file's parent folder directly and deduplicates with a set, where it used to re-join every path prefix and scan the parent's children per file. 507 ms to 114 ms on 140,169 paths, 94 ms to 26 ms on the 39,839 paths that remain after the ignore list (counted from a `find` listing; the app itself reported 39,853).
- **Walker**: `walk_workspace` reads the entry type from the directory record and no longer calls `lstat` per entry.
- **CLI and MCP**: `brainmap config ignore_dirs` and `config_get` with `key: "ignore_dirs"` return the effective list; `unignore_dirs` returns the stored key.
- **Docs**: `docs/decisions/008-ignored-directories.md`, `docs/06-architecture.md` § Ignored directories and § Search index recovery, `docs/02-data-model.md` § `ignore_dirs` and `unignore_dirs`.

## Fix: Font Presets Fell Back Silently; Monaco and IntelliJ Fonts Added

- **Bug**: nine presets (Inter, Roboto, Lora, Merriweather, JetBrains Mono, Fira Code, Cascadia Code, Source Code Pro, IBM Plex Mono) were neither bundled nor installed, so choosing them changed nothing. "SF Pro" named families WebKit does not resolve. Font sizes were unaffected.
- **Fix**: fonts are bundled offline from `@fontsource` packages in `crates/app/src/fonts.ts` (variable builds where available, with italics). SF Pro was removed because with a working value it duplicates System Default.
- **New presets**: Monaco, Menlo, Courier New, Andale Mono, Inconsolata, Roboto Mono, DejaVu Sans Mono, Ubuntu Mono, Open Sans, Source Sans 3, IBM Plex Sans.
- **Settings**: `FontFamilySelect` builds its groups from each preset's `group`; the tab header font now uses it, so choosing Custom no longer stores the literal `custom`. Stored values of changed presets are migrated on load through `migrateFontValue`.
- **Tests**: `src/stores/fontPresets.test.ts` checks every bundled preset against the family name its package declares and the import in `fonts.ts`, and covers the migration from persisted prefs.

## Fix: Closing an Untitled Tab Overwrote the Neighboring Note

- **Data loss bug**: closing a dirty untitled tab with "Don't Save" replaced the body of the tab that became active (note or plain file) with the untitled text, and auto-save wrote it to disk 1.5 seconds later. The frontmatter survived because the save went through `update_note` with only `body` set. Saving the untitled tab as a new note left the same text stashed in the neighboring tab, to be written the next time that tab was opened.
- **Root cause**: `snapshotToActiveTab()` in `editorStore.ts` wrote the editor buffer into `tabStore.activeTabId`. `closeTab` moves `activeTabId` to the neighbor before the editor is swapped, so the closed tab's buffer was stashed in the neighbor and restored as its dirty body.
- **Fix**: the editor writes into the tab that owns the buffer (`editorTabId()`, derived from `activeNote` / `activePlainFile` / the new `untitledTabId`). All editor-to-tab writes go through `patchEditorTab`. `untitledTabId` is part of `SegmentSnapshot`.
- **Same class, also fixed**: a save that finished after a tab switch put the saved note back into the editor under the other tab (`saveNote`, `markExternalChange`, `refreshActiveNote`, and `resolveConflict` now re-check the path after each `await`); activating a custom viewer tab stashed the previous buffer in the viewer's tab; `activateUntitledTab` returned early after a neighbor close and kept showing the closed tab's text; "Close All Tabs" never saved the active dirty note because `saveActiveIfDirty` tested a field that does not exist.
- **Tab stash stays current**: saves, conflict resolution, and frontmatter edits now mirror `editedBody`, `editedFrontmatter`, `conflictState`, and the frontmatter undo stacks into the owning tab.
- **Found in review, also fixed**: a note or plain file that was still loading adopted text written to the buffer during the load (reachable from the PDF viewer's "copy selection to new note"), so `updateContent`, `updateRawContent`, and `updateFrontmatter` now do nothing while the buffer has no owner, and `openUntitledTab` resolves to the new tab id or null; moving or renaming the folder of the open plain file left the buffer on the old path, so `executeMoveOrRename` and `postMoveCleanup` now reload plain files as they did notes.
- **Buffer generation**: every buffer swap (`openNote`, `openPlainFile`, the untitled-tab actions, `clearForCustomTab`, `clear`, segment restore) takes a new generation, and an async step that was overtaken drops its result. Before this, a slow note read that landed after the user had opened a plain file left both in the buffer and the next save wrote the note's edits to the plain file. `saveNote` now prefers `activeNote` when both are set, the same precedence `editorTabId()` uses.
- **Tests**: `stores/tabActions.test.ts` runs the real `editorStore`, `tabStore`, `undoStore`, and `useAutoSave` together. It has 34 cases. The owner, path, and view-mode guards were each checked by removing the guard and watching a case fail. The generation checks were checked together, by disabling `wasOvertaken`; the check inside `restoreSnapshot` is covered only through `invalidatePendingEditorLoads` itself. `tests/e2e/untitled-tab-close.spec.ts` closes an untitled tab through the real dialog and compares the neighboring note's file on disk after the auto-save window; it fails on the previous code.
- **E2E helper**: `executeAsyncJs` in `tests/e2e/helpers.ts` returns the resolved value of an async snippet, which `executeJs` cannot do.

## Installed App Auto-Update (macOS)

- **`scripts/install-app.sh`** builds a release bundle from the working tree and installs it as `/Applications/BrainMap.app`. The swap is a rename, so a failed build or a failed copy leaves the previous app in place, and an interrupted swap is repaired on the next run.
- **`post-commit` and `post-merge` hooks** in `.githooks/` refresh the app in the background after every commit or merge on `main`. The hooks skip agent worktrees and other branches, and never delay or fail the git operation.
- **Content fingerprint**: `--if-changed` rebuilds only when the files under `crates/app`, `crates/core`, the root `Cargo.toml`, or the app's `Cargo.lock` differ from what was last installed, so docs-only commits cost nothing. Uncommitted changes are part of the build, which keeps the installed app identical to what dev mode runs.
- **Single-flight with coalescing** through `lockf`: hook requests that arrive during a build collapse into one follow-up check, including after a failed build.
- **`--status`** reports what is installed against the current source.
- **No duplicate entries in the Apps view**: the bundle is removed from `target/` on every exit, because macOS lists every `.app` bundle on disk.
- **Release build fix**: the release-only `mcp-noop` plugin registration in `lib.rs` did not compile (`E0283`, config type could not be inferred). It now names the config type explicitly.
- **Install skips `tsc`**: the bundle is produced with `vite build` only, so type errors do not block installing the app.
- **Tests**: `scripts/install-app.test.sh` exercises the script and the hooks against throwaway repositories with a stubbed build, and is the first step of `check.sh` on macOS.

## Symlink Support

- **File tree follows symlinks**: a symlinked directory inside the workspace appears in the file tree with a small arrow overlay icon (lower-right corner of the folder icon, IntelliJ-style). Expanding it shows its contents under the in-workspace symlink prefix. Cycle detection via canonical-path tracking; broken symlinks are skipped with a `tracing::warn!` log entry.
- **Graph indexer follows symlinks** with canonical-path dedup: when the same canonical file is reachable via multiple relative paths (e.g., an in-workspace symlink aliasing existing content), only one entry enters the graph. Tiebreak: shortest component count, then lexicographic.
- **Watcher**: out-of-workspace symlink targets get an additional recursive watch; events fired under the canonical target are rewritten to the in-workspace symlink prefix before processing. Longest-prefix-first matching for nested symlinks.
- **Delete semantics**: deleting a folder that *is* a symlink removes only the link entry. The target's contents are preserved. New `Workspace::detach_note` updates in-memory graph + index without touching disk; `delete_remaining_files_recursive` was tightened to remove inner symlink entries via `fs::remove_file` (never recurses into the target).
- **CSV reader follows symlinks**: `handle_read_csv_file` previously rejected symlinks as a path-traversal hardening. With workspace-wide symlink support, this would block legitimate access to CSVs inside symlinked directories, so the rejection was removed. Path-traversal via `..` is still blocked by `validate_relative_path`. The 50 MB cap still applies to the resolved file.
- **`import_files` still skips symlinks** (importing copies rather than aliases is the documented behavior of that tool).
- **Watcher escape hatch**: `BRAINMAP_DISABLE_SYMLINK_WATCH=1` skips the extra recursive watches on out-of-workspace symlink targets. Users on hydrate-on-demand filesystems (OneDrive placeholders, Dropbox smart-sync) can opt out if `notify::watch()` registration stalls during workspace open. The file tree and graph still follow symlinks; only live updates inside the target are disabled.
- **New Tauri command**: `list_workspace_symlinks` returns workspace-relative paths of symlinked directories. Frontend stores these in `useGraphStore.workspaceSymlinks: Set<string>` and passes them to `buildTree` for icon overlay rendering. Refreshed on full topology reload only — runtime-created symlinks won't show their icon until reload.
- **Seed fixture**: `seed/External-Linked` is a relative symlink to `../seed-external/Linked-Notes/` (a directory checked into the repo as a sibling of `seed/`). On macOS / Linux git clones this materializes as a real symlink (`mode 120000`). On Windows clones without `core.symlinks=true` it materializes as a regular file containing the target text. The walker skips it via the broken-symlink path and the app continues without crashing.
- **Known limitations**: (1) multi-segment workspaces with watches whose canonical targets overlap can deliver the same event twice; (2) symlinks created at runtime (e.g., via Finder while the app is running) won't show their icon until the workspace is reloaded.

## CSV / TSV Viewer

- **Dedicated `"csv"` tab kind** for `.csv` and `.tsv` files, opened via the custom-tab pattern (see `docs/extension-guides/add-file-type-editor.md`).
- **Text view (default)**: raw file content in a plain `<pre>` block. Instant load; no markdown pipeline, no syntax tree iteration.
- **Data view (opt-in)**: virtualized table via `@tanstack/react-virtual` with sortable columns (click header cycles `asc → desc → none`), per-column substring filter inputs (150 ms debounced), sticky header, 180 px fixed columns with ellipsis + hover tooltip, and a "Treat first row as header" checkbox for CSVs with preamble metadata lines.
- **PapaParse in worker mode** keeps the main thread responsive during parse. Module-level LRU cache (last 3 paths) so tab switches + reopens within a session are free.
- **Dedicated 50 MB cap** via `handle_read_csv_file` Rust command (separate from the 5 MB generic plain-file cap) with a `CSV_FILE_TOO_LARGE` tagged error surfaced as the shared `PlainFileErrorPlaceholder`.
- **Security**: server-side extension check and symlink rejection in `handle_read_csv_file` so the higher cap cannot be used to read arbitrary files.
- **Non-markdown plain files** (`.log`, `.txt`, `.json`, etc.) now render via `MarkdownEditor raw={true}` with `MarkdownPreview` skipped, preventing the main-thread freeze that occurred when `remark-gfm` / `rehype-raw` tried to parse large non-markdown content as markdown.

## Full Drag-and-Drop Support

- **Inbound file drops (Finder → app)**: Drag files from Finder into BrainMap to import them into the workspace root. Uses Tauri's native `onDragDropEvent` API with `dragDropEnabled: true`. Shows a visual overlay during drag-over.
- **Outbound file drag (app → Finder)**: Alt+drag a file tree item to export it to Finder or other apps. Uses `@crabnebula/tauri-plugin-drag` for native OS drag.
- **Internal drag rewritten to mouse events**: File tree reorder/move now uses `mousedown`/`mousemove`/`mouseup` instead of HTML5 drag events. This is required because Tauri's `dragDropEnabled: true` intercepts all HTML5 drag events on macOS WKWebView. A floating ghost element follows the cursor during drag. All existing reorder, move-to-folder, and move-to-root functionality is preserved.

## External File Change Detection

- **Live reload for `.md` files**: When a markdown note is modified outside the app, the graph view updates node metadata (title, type, tags) immediately and the editor auto-reloads content (or shows a conflict banner if the note has unsaved edits). Backend watcher now emits a `node-updated` event alongside `topology-changed` for file modifications.
- **Live reload for canvas/excalidraw files**: External changes to `.canvas` and `.excalidraw` files trigger an automatic reload in both the left-panel canvas viewer and editor tabs. Uses a `tabReloadKeys` counter in uiStore that the editor components subscribe to.
- **Refresh button now reloads editor content**: The "Reload Filesystem" button in the status bar (Cmd+Shift+R) now also refreshes the active editor/canvas content, not just the graph topology.
- **Dirty file protection**: If the editor has unsaved changes when an external modification arrives, a conflict banner is shown instead of silently overwriting. Applies to markdown notes, canvas, and excalidraw editors.

## Video Viewer

- **Dedicated video viewer**: Video files (`.mp4`, `.webm`, `.mov`, `.avi`, `.mkv`, `.ogv`) now open in a built-in viewer with native playback controls (play/pause, seeking, volume, fullscreen).
- **Playback speed control**: Toolbar dropdown to select speed (0.25x, 0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x).
- **File info**: Toolbar displays file name and file size.
- **Read-only**: No save logic — uses Tauri's asset protocol to load videos directly. 2 GB size limit.

## Image Viewer

- **Dedicated image viewer**: Image files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.ico`, `.bmp`) now open in a built-in viewer instead of showing "Binary file — cannot be displayed".
- **Zoom and pan**: Ctrl/Cmd+scroll to zoom, click-and-drag to pan. Toolbar buttons for zoom in/out and reset.
- **Image info**: Toolbar displays file name, pixel dimensions, and file size.
- **Read-only**: No save logic — uses Tauri's asset protocol to load images directly.

## Typed Canvas Cards (Card Kinds)

- **Summary, Question, Transition**: Three semantic card kinds for text nodes. Each has a colored badge label and solid border for visual differentiation.
- **Create via toolbar or context menu**: Shape dropdown includes card kinds; pane context menu has dedicated "Add X Card" items.
- **Change card kind**: Right-click a text node → "Change Card Kind..." to convert between plain text and any card kind.
- **Backward compatible**: `cardKind` is an optional extension field in the JSON Canvas format — older versions silently ignore it.

## Canvas Support (JSON Canvas)

- **Standalone `.canvas` files**: Create, open, and edit spatial canvas views using the open JSON Canvas specification (jsoncanvas.org).
- **4 node types**: File references (note cards with title/type/tags), text cards, link nodes, and group containers.
- **Edge connections**: Draw edges between nodes by dragging from handle to handle. Edges support labels and directional arrows.
- **Note-aware**: File nodes reference real `.md` files — show live title, type badge, and tags from the graph. Double-click opens the note.
- **React Flow**: Powered by @xyflow/react with zoom, pan, fit-to-view controls, and grid background.
- **Auto-save**: Debounced save (1.5s) on every position change, edge addition, or node modification.
- **Canvas theme**: Independent light/dark setting in Settings modal.
- **Sample canvas**: `seed/The Smoking Controversy.canvas` demonstrates the format with 5 file nodes, 2 text annotations, and labeled edges.
- **Error boundary**: Prevents app crash; "Open as Text" and "Retry" fallback buttons.

## Excalidraw Drawing Support

- **Standalone `.excalidraw` files**: Create, open, and edit Excalidraw drawings directly in BrainMap with the full Excalidraw editor.
- **Lazy-loaded**: `@excalidraw/excalidraw` package is dynamically imported only when opening a drawing, keeping the main bundle small.
- **Auto-save**: Debounced auto-save (1.5s) with content-aware dirty tracking — selection-only changes don't trigger writes.
- **Dark mode**: Follows the app's editor theme setting.
- **File tree integration**: `.excalidraw` files appear with a pencil icon. Right-click context menu includes "New Drawing Here" / "New Drawing at Root".
- **Tab system**: Full tab support — multiple drawings can be open simultaneously, dirty dot indicator, Cmd+S manual save, save-on-close.
- **Error recovery**: Malformed JSON shows an error with "Open as Text" fallback.
- **No backend changes**: Phase 1 is frontend-only; drawings are plain JSON files managed via existing `readPlainFile`/`writePlainFile` API.

## Editor — Enhanced List Styling

- **Accent-colored markers**: Unordered bullets and ordered numbers now render in `var(--accent)` with `font-weight: 600` in both Edit and Preview modes, improving contrast across all themes.
- **Depth-aware bullet shapes**: Unordered list bullets change shape by nesting depth (cycles every 3 levels). Configurable via "List bullet style" in Settings with 4 presets: Classic (● ○ ▪), Dash (— – ·), Arrow (▸ ▹ ▪), Minimal (• • •).
- **Styled ordered markers**: Ordered list numbers/letters/roman numerals are replaced with accent-colored widgets in Edit mode (cursor-aware — raw marker shown on active line).
- **Preview nested list borders**: Nested lists in Preview mode get a subtle left border (`color-mix(accent, 25%)`) for visual hierarchy.
- **Customizable bold/italic**: Bold weight configurable (500–900) via Settings. Both bold and italic text can be accent-tinted (0–40% blend with accent color) for better visual distinction. Applied in both Edit and Preview modes via live CSS variables (no editor recreation needed).

## Editor — Attention Callout

- **Block callout**: `[!attention] Title { ... }` renders with amber-orange (#ff6b35) border, TriangleAlert icon, cursor-aware header widget, and fold support.
- **Inline citation**: `[!attention some text]` with 4 toggleable display styles (underline, pill, icon, quotes) — same as source/example/math.
- **Settings**: "Attention citations" style selector in Settings modal.
- **Preview**: Styled inline rendering in MarkdownPreview via remarkInlineSource plugin.

## Final Polish — Settings & File Management

Five remaining features:

- **Move to... modal**: Right-click file/folder → "Move to..." opens a dialog with folder search/autocomplete. Select a destination folder to move the item.
- **Open in Default App**: Right-click → "Open in Default App" opens the file in its system default application via Tauri shell plugin.
- **Spell checking**: Native browser spell check enabled via `spellcheck="true"` on CodeMirror content. Toggle in Settings.
- **Line wrap toggle**: `EditorView.lineWrapping` now conditional on Settings toggle (default: on).
- **Indent size**: Configurable indent size (2/4/8 spaces) via `indentUnit` facet. Select in Settings.

## Files Panel — Phase A

Eight file management features to close the Obsidian gap:

- **Show in Finder**: Right-click file/folder → "Show in Finder" reveals in macOS Finder (or platform equivalent).
- **Copy file path**: "Copy Relative Path" and "Copy Absolute Path" context menu items for files and folders.
- **Collapse all**: Toolbar button clears all expanded folders.
- **Auto-reveal active file**: When opening a note from graph/search/links, the file tree auto-expands parents and scrolls to the file. Togglable in settings.
- **Sort order**: Dropdown in tree toolbar — Name A→Z, Name Z→A, Modified ↓, Modified ↑. Requires `modified` field added to `NodeDto` (full Rust chain: `NodeData` → `NodeDto`).
- **Move to trash**: File deletion now moves to system trash (macOS Trash, Windows Recycle Bin) instead of permanent deletion. Uses `trash` crate in the Tauri app layer.
- **Duplicate**: Right-click note → "Duplicate" creates a copy with " (copy)" suffix and opens it.
- **Modified timestamp in graph**: `NodeData` and `NodeDto` now include `modified: Option<NaiveDate>` / `modified: string | null`, enabling timestamp-based features.

Backend: `trash` crate added, `reveal_in_file_manager` + `duplicate_note` Tauri commands. Frontend: sort dropdown, collapse button, auto-reveal, 7 new context menu items.

## Editor Phase C2 — Polish

Three editor polish features:

- **Heading folding**: Content under headings can be collapsed/expanded via fold gutter arrows. Folds from heading to the next heading at same-or-higher level. Skips headings inside fenced code blocks.
- **Unified context menu**: Right-click shows a single context-aware menu: Cut/Copy/Paste, formatting options when text is selected, Copy File Reference, and Format Table when cursor is in a table. Replaces two separate context menus.
- **Table insertion**: Toolbar button inserts a 3×3 markdown table at cursor.

## Editor Phase C — Slash Command Menu

Notion-style slash command menu for the CodeMirror editor:

- **Slash commands**: Type `/` at line start or after whitespace to open a command palette. Commands are grouped into sections: Headings, Lists, Blocks, BrainMap, and Callouts.
- **16 commands**: Heading 1–3, Bullet/Numbered/Task list, Blockquote, Code block, Divider, Table, Link, Inline Source citation, and all 4 callout types (AI Answer, Source, Question, Key Insight).
- **Fuzzy filtering**: Type after `/` to filter by keyword or label (e.g., `/so` shows "Inline Source" and "Source Callout").
- **No false triggers**: The `/` only activates at line start or after whitespace — URLs like `https://` and paths like `and/or` are ignored.
- **Visual polish**: Lucide SVG icons per command (13 unique), `/keyword` badges, callout-colored icon backgrounds, subtle accent-tinted selection highlight, grouped section headers. Uses CM6's `addToOptions` and `optionClass` APIs.
- Reuses existing formatting helpers (`setHeading`, `toggleLinePrefix`, `insertCallout`, etc.) and callout type definitions from `calloutTypes.ts`.

New file: `cmSlashCommands.ts` (command definitions, SVG icon registry, completion source, autocompletion factory). 20 unit tests.

## Editor Phase A — Foundational Editing

Four foundational CodeMirror 6 features added to close the gap with standard text editors:

- **Find & Replace**: Cmd+F opens find panel, Cmd+H opens find-and-replace. Styled to match all 8 app themes.
- **List auto-continuation**: Pressing Enter after `- item` or `1. item` auto-continues with the next marker. Double-Enter on an empty marker removes it. Blockquote continuation (`> `) also works. Provided by `markdown()` which includes `markdownKeymap` at `Prec.high`.
- **Bracket auto-close**: Typing `(`, `[`, `{`, or `` ` `` auto-inserts the closing pair. Quotes (`"`, `'`) intentionally excluded to avoid interfering with prose.
- **Tab indent/outdent with marker cycling**: Tab on ordered list lines indents and cycles the marker style (IntelliJ-style): `1.` → `a.` → `i.` → `1.` based on nesting depth. Shift+Tab reverses. On non-list lines, Tab/Shift+Tab indent/outdent normally.

New deps: `@codemirror/search`, `@codemirror/autocomplete`.

## Editor Phase B — Markdown-Specific Features

Four markdown-specific features to close the gap with Obsidian/Typora:

- **Smart paste**: Pasting a URL while text is selected wraps as `[selected text](url)`. Falls through to normal paste otherwise.
- **Note autocomplete**: Typing `[[` triggers an autocomplete popup with note titles and paths from the graph store. Select to insert `[[path]]`.
- **Word count**: Live word count displayed in the status bar, derived from `editedBody` via `useMemo`.
- **Document outline**: Dropdown button (`≡`) in the editor toolbar showing all headings with indentation. Click to scroll to heading. Skips headings inside fenced code blocks.

## Phase 1c — Desktop App

UX improvements shipped: fcose/dagre graph layouts, edge label toggle, resizable panels (react-resizable-panels v4), file tree (Cmd+B), focus mode (button / Escape), related notes footer, debug cleanup. Additional opportunities implemented: node sizing by in-degree, color legend overlay (Legend toggle in graph toolbar), hover tooltips on graph nodes.

### Graph/Files Tab Toggle
Obsidian-style left panel; Cmd+B switches between tabs, both panels kept mounted with CSS display toggle to preserve Cytoscape state.

### Graph Visual Overhaul
Small glowing nodes (6px base, scales by in-degree), labels hidden until ~127% zoom, thin semi-transparent edges (line-opacity 0.35), vee arrowheads, dark canvas background (#13131a). Aggressive fcose params (repulsion 75000, edge length 280, elasticity 0.30, gravity 0.04, gravityRange 5.0, numIter 2500) for better spread; edge type filter popover in graph toolbar (Edges button with active badge showing visible/total count).

### Focus in Graph
Right-click a note or folder in Files view -> "Focus in Graph" switches to Graph tab and shows only that note + direct neighbors (or all notes in a folder); focal note is visually enlarged; "Focus x" button in toolbar clears focus; clicking the active Graph tab also clears focus. Pure client-side filtering via `graphFocusFilter.ts` (no extra API calls).

116 Rust tests + 170 Vitest unit tests.

## Phase 2+3 Gaps

YAML output, 6 additional MCP tools (node_move, config_set, federation_list/add/remove, batch), 3 MCP resources, short CLI aliases (ls/new/s).

## Desktop App Features

### Settings Modal
Gear icon in StatusBar + Cmd+, opens Obsidian-style Settings modal with independent font controls for Editor (family + size, monospace presets) and Interface (family + size, sans-serif presets), plus Theme selection (light/dark/system). Preferences persisted to `brainmap:uiPrefs` localStorage. Theme now also persisted (previously reset to "system" on reload).

### Segments
Named persisted workspaces (Obsidian-style vaults); SegmentPicker home screen replaces WorkspacePicker; `segmentStore` with localStorage persistence (`brainmap:segments`); `closeWorkspace` action returns to home screen; segment name shown in StatusBar (fallback to folder basename); close button in StatusBar.

### IDE-style File/Folder Creation
Toolbar with `+` (New Note) and (New Folder) buttons; right-click context menu with "New Note Here"/"New Subfolder Here" on folders and "New Note in Folder" on notes; `create_folder` Tauri command (path-traversal-safe); `CreateNoteDialog` with Note/File mode toggle -- Note mode auto-appends `.md` and shows Title/Type/Tags fields, File mode creates plain files with any extension (rejects `.md`); `create_plain_file` Tauri command (creates parent dirs, existence check, path-traversal-safe); `CreateFolderDialog` center modal for folder creation (pre-populates path from context, replaces inline input); empty folder tracking via `emptyFolders` Set in UIStore so newly created folders without notes remain visible in the file tree (cleared on workspace reset, updated on folder deletion).

### Global Zoom
Cmd+`+`/`=` zoom in, Cmd+`-` zoom out, Cmd+`0` reset -- applies CSS `zoom` to the entire app; persisted to `brainmap:uiPrefs.uiZoom`; range 0.5-2.0 in 0.1 steps.

### Native Folder Browse Dialogs
SegmentPicker uses `@tauri-apps/plugin-dialog` for native OS folder picker; "Browse..." button in create form, "Open Folder..." buttons on home view (empty state + segment grid); `pickFolder` utility in `api/pickFolder.ts`.

### Editable Frontmatter
"Edit Metadata" collapsible section (collapsed by default) with all fields editable -- Title, Type, Status, Tags, Source, Summary, Created/Modified (read-only), Extra fields. Cmd+S saves both body and frontmatter; graph store synced on title/type changes; title validation blocks empty saves.

### Editor Visual Upgrade
Hero header with large title + colored type pill + tag chips + status dot + source attribution; both edit/preview views mounted simultaneously with CSS opacity transition (preserves CodeMirror cursor/scroll/undo); related notes as card grid with type-colored left bars; heading accent bars (h2/h3 left border); softer heading colors (accent-tinted via color-mix); blockquote background tint; editor body inset shadow; branded empty state. Unified type-color palette between file tree dots and graph nodes.

### Cmd+Click Link Navigation
Cmd+Click on inline markdown links `[label](path.md)` in the CodeMirror editor navigates to the linked note; plain click on links in preview mode navigates; visual cursor feedback (pointer on Cmd+hover); path resolution handles relative paths and URL-encoded characters; `cmLinkNavigation.ts` CodeMirror extension + `resolveNotePath.ts` utility.

### Graph Visual Upgrade (12 Enhancements)
Neighborhood highlight on hover (dim non-neighbors to 12% opacity), edge color gradients (source->target node colors via imperative styling), animated node entrance (staggered fade-in on first load), glassmorphism toolbar/legend/tooltip/popover (backdrop-filter blur), rich hover tooltip (lazy-loaded tags/summary via `get_node_summary` Tauri command with cache), label background pills, hover pulse animation, smooth layout transitions (500ms animated), Lucide SVG icon nodes (type-colored icons matching file tree, replacing abstract shapes; `graphIcons.ts` builds SVG data URIs from Lucide icon paths; transparent node background with `background-image`), cluster hulls (convex hull algorithm with cached model-coordinate geometry, drawn on canvas overlay), edge directionality particles (rAF canvas animation with golden-ratio phase offsets, auto-disable at 200+ edges), minimap (second read-only Cytoscape instance with viewport rectangle). New files: `graphHulls.ts`, `graphParticles.ts`, `graphStyles.test.ts`, `graphHulls.test.ts`, `graphIcons.ts`, `graphIcons.test.ts`.

### Link Editor UI
LinksEditor component in Edit Metadata section shows existing outgoing links with rel label + target title + remove button; add row with datalist autocomplete (all workspace notes), edge type selector (12 user-selectable types, excludes auto-generated contains/part-of/mentioned-in), duplicate detection; uses createLink/deleteLink APIs directly; `refreshActiveNote` editorStore action preserves dirty state during link operations; graph store synced via `applyEvent`.

### Editor Formatting Toolbar
Toolbar row above editor body (edit mode only) with Bold, Italic, Strikethrough, Inline Code, H1/H2/H3, Bulleted List, Numbered List, Blockquote, Link, Horizontal Rule buttons; keyboard shortcuts Cmd+B (bold), Cmd+I (italic), Cmd+Shift+X (strikethrough), Cmd+E (inline code), Cmd+K (link), Cmd+Shift+1/2/3 (headings) via CodeMirror keymap; Cmd+B is context-aware (bold in editor, sidebar toggle elsewhere); `cmFormatting.ts` pure formatting functions + `EditorToolbar.tsx` component; `toggleOrderedList` with auto-incrementing numbers.

### Related Notes Direction Grouping
RelatedNotesFooter splits edges into "Outgoing" and "Incoming" sections with group labels, per-group "show more" expansion, and directional arrow indicators. Related note hover tooltip: glassmorphism tooltip on card hover showing full title, type pill, direction + rel, status, summary, and tags; enriched data lazy-loaded via `getNodeSummary` with per-path cache.

### Create & Link in LinksEditor
When typing a non-existent note title in the Links editor, a "Create & Link" button replaces the "+" button; clicking opens CreateNoteDialog pre-filled with the title; after creation, the link is automatically added and the user stays on the current note; UIStore coordination via `createNoteMode`/`createAndLinkSource` fields (no callbacks in state).

### File/Folder Deletion
Right-click "Delete"/"Delete Folder" in Files panel with confirmation dialog; backlink warning with source list (force-delete option); unsaved changes warning; `delete_folder` Tauri command with path-traversal validation, intra-folder backlink exclusion, partial failure handling, and non-recursive directory cleanup; `ConfirmDeleteDialog` component; danger-styled context menu items; editor/graph focus auto-cleared on deletion.

### File Operation Undo/Redo
Cmd+Z / Cmd+Y (or Cmd+Shift+Z) undo/redo create-note, create-folder, delete-note, delete-folder when focus is outside CodeMirror editor; `undoStore` Zustand store with bounded command stack (20 items), full note snapshots for delete undo, two-pass folder restore (notes first, then links), `isProcessing` concurrency guard, toast notifications via `UndoToast` component; smart refusal (won't undo create if note has been modified); undo stack cleared on workspace close.

### File Tree Modernization (6 Features)
Lucide React icons for note types (10 distinct icons colored by type via `getNodeColor`) and folders (open/closed states) replacing CSS dots/chevrons; indent guides (vertical lines at each nesting level via `indent-guide` spans); note count badges on folders showing descendant count; hover actions "..." button (appears on hover, opens context menu at button position); smooth expand/collapse animation (CSS `grid-template-rows` 0fr->1fr, 150ms, with lazy mount optimization); fuzzy filter with character highlighting (`fuzzyMatch.ts` utility, greedy left-to-right scan, `<mark>` segments for matched characters). New files: `fileTreeIcons.tsx`, `fuzzyMatch.ts`.

### Auto-save
Debounced 1.5s auto-save on edit, save on note switch and window blur; `autoSave` boolean in PersistedPrefs (default: true); toggle in Settings modal Appearance section; `useAutoSave` hook with Zustand subscriptions in `hooks/useAutoSave.ts`; `openNote` awaits `saveNote()` before switching when auto-save enabled.

### Virtual Folder Nodes
Folders are first-class graph nodes (`note_type: "folder"`) auto-generated from directory structure during workspace load; `compute_folder_hierarchy` in `graph.rs` replaces old `compute_implicit_edges`; `contains` edges connect folders to direct children (notes and subfolders); notes can create explicit links targeting folder paths; `ensure_folder_nodes`/`prune_empty_folder_nodes` maintain folder nodes during incremental ops (`create_note`, `delete_note`, `add_file`, `remove_file`, `move_note`); folder nodes rendered in graph with folder icon and gray color; clicking a folder node in graph triggers focus instead of opening editor; folder nodes visible in LinksEditor autocomplete with "(folder)" suffix; `get_node_summary` handler returns synthesized summary for folder nodes.

### Custom Callout Blocks
Obsidian-compatible `> [!type]` syntax with 4 built-in types (ai-answer, source, question, key-insight); styled preview cards with Lucide icons and per-type colors; `insertCallout` formatting function; callout picker dropdown in EditorToolbar; unknown callout types render with fallback neutral styling; `calloutTypes.ts` single source of truth for type definitions; `--callout-color` CSS custom property for type-agnostic styling.

### Multi-tab Editor
Tab bar above editor showing all open files; clicking a note always opens in a new tab (never replaces); `tabStore` Zustand store manages tab array with per-tab state (editedBody, editedFrontmatter, isDirty, conflictState, fmUndoStack, fmRedoStack, viewMode, scrollTop, cursorPos); tab switch snapshots current state before switching and restores target tab state; only one CodeMirror instance mounted at a time; tab ID = file path (one tab per file); new tabs inserted after active tab; close tab activates next (or previous if last); Cmd+W closes active tab; middle-click closes tab; dirty dot indicator on tabs; auto-save always on (removed toggle); background tab external changes handled (clean tabs silently update, dirty tabs show conflict banner on switch); tab bar with horizontal scroll overflow; `TabBar.tsx` component uses `NoteTypeIcon` from `fileTreeIcons.tsx`; `viewMode` moved from EditorPanel local state to editorStore (persisted per-tab); scroll/cursor position restored on tab switch via `requestAnimationFrame`; `tabStore.reset()` called on workspace close; deleted notes/folders auto-close their tabs.

### Untitled Tabs (VS Code-style "New File")
"+" button on tab bar and Cmd+N create new untitled tabs with synthetic IDs (`__untitled__/N`); content lives only in memory until user saves via Cmd+S which opens CreateNoteDialog as "Save As"; closing an untitled tab with content shows 3-button "Save / Don't Save / Cancel" dialog (`UnsavedChangesDialog` component with promise-based resolver in `unsavedChangesPrompt.ts`); auto-save skips untitled tabs; `beforeunload` warns about unsaved untitled tabs on window close; `isUntitledTab(id)` helper exported from tabStore; `_untitledCounter` in tabStore tracks numbering; `isUntitledTab` boolean in editorStore drives EditorPanel rendering (simplified view: title + CodeMirror, no metadata/related notes); CreateNoteDialog `save-as` mode pre-fills body and closes untitled tab on success; `tabActions.ts` routes to `activateUntitledTab` for untitled next-tab navigation. New files: `unsavedChangesPrompt.ts`, `UnsavedChangesDialog.tsx`.

### Obsidian-style Layout Redesign
Three-column layout with fixed-width icon sidebar (40px, Files/Graph/Search icons with Lucide React), switchable content panel (30% default), and editor panel (70% default); `IconSidebar.tsx` component with active indicator (left border accent); `activeLeftTab` state replaces `treeOpen` boolean (default: `"files"` so app starts in Files view); `leftPanelCollapsed` state replaces search panel collapse; search moved from bottom-right vertical split to left content panel as third sidebar option; all three views (GraphView, FileTreePanel, SearchPanel) kept mounted with CSS display toggle; Cmd+B toggles content panel visibility; `toggleFocusMode` syncs `leftPanelCollapsed`; `setGraphFocus` atomically switches to graph tab.

### Per-tab Panel Sizes
Each sidebar tab (files/graph/search) has independent content/editor proportions persisted to localStorage; defaults files=20/80, graph=80/20, search=20/80; `PanelSizes` nests `TabPanelSizes` under tab keys; `getTabSizes()` helper with fallback to defaults; `savePanelSizes(tab, sizes)` API; imperative `resize()` via panel refs on tab switch; `loadStoredSizes()` migrates old flat format.

### Multi-segment Support
Multiple workspaces open simultaneously with fast switching; backend `AppState` uses per-slot locking (`RwLock<HashMap<String, Arc<Mutex<WorkspaceSlot>>>>`) so operations on different segments never contend; path canonicalization prevents duplicate slots; `open_workspace`/`close_workspace`/`switch_workspace` Tauri commands; per-slot file watchers with `workspace_root` field in events; frontend state-swap pattern (single set of Zustand stores, snapshot/restore on switch) via `segmentStateCache.ts`; `SegmentSnapshot` captures all workspace-scoped state (graph, editor, tabs, undo, navigation, UI); transient flags (`savingInProgress`, `isLoading`, `_navigating`) never captured, always restored as `false`; `applyTopologyDiff` pure function shared by live and cached event paths; `switchSegment` in workspaceStore handles save/cache/switch/restore with rollback on failure and `switchInProgress` concurrency guard; `closeSegment` saves dirty state before cleanup; segment switcher dropdown in StatusBar (open segments list, switch/close/add); IconSidebar close button uses `closeSegment`; `beforeunload` checks dirty untitled tabs across all cached segments; background segment events update cached snapshots via `applyEventToSnapshot`. New files: `segmentStateCache.ts`, `graphDiff.ts`.

### Home Note System + Graph Layout Expansion
`index`-type notes auto-detected as graph home/entrypoint on workspace open; auto-focuses graph with radial layout centered on home note; user can designate any note as home via right-click "Set as Home Note" in file tree or graph context menus; home note rendered with gold glow/ring (`node.home-node` class); Home button in graph toolbar returns to radial + focus on home note; 5 graph layouts in dropdown (Force, Hierarchical, Radial, Concentric, Grouped by Type); Radial uses Cytoscape built-in `breadthfirst` with `circle: true` centered on home/most-connected node; Concentric arranges nodes in rings by degree; Grouped by Type pre-positions nodes in type clusters then runs fcose with `randomize: false` for stable grouping; home note persisted per-workspace in `brainmap:uiPrefs.homeNotes`; `useHomeAutoFocus` hook in App.tsx for reactive auto-focus; `autoDetectHomeNote` pure utility in `utils/homeNoteDetect.ts`; `loadHomeNoteForWorkspace` exported from uiStore; `homeNotePath` in `SegmentSnapshot` for multi-segment support; `applyEventToSnapshot` clears home note if deleted node matches; `GraphLayout` type exported from uiStore. New files: `hooks/useHomeAutoFocus.ts`, `utils/homeNoteDetect.ts`, `utils/homeNoteDetect.test.ts`.

### Drag-and-drop File/Folder Moving
HTML5 native DnD in FileTreePanel for moving notes and folders between directories; `move_note` Tauri command (wires existing `Workspace::move_note` which rewrites backlinks + outgoing links); `move_folder` Tauri command with new `Workspace::move_folder` method (atomic directory rename, bulk backlink rewriting, graph reconstruction with pre-collected edge strategy); path traversal validation on both commands; `renamePath`/`renamePathPrefix` tabStore actions for tab ID updates; `move-note`/`move-folder` undoable actions with tab/editor/UI cleanup via `postMoveCleanup` helper; visual feedback (drag opacity, dashed outline on drop targets, root drop zone highlight); auto-expand collapsed folders on 600ms hover; refuses folder move if non-active dirty tabs exist; `computeNewPath`/`isValidDrop` pure utilities in `utils/fileTreeDnd.ts`; bugfix: `move_note` now rewrites the moved note's own outgoing relative link targets. New files: `utils/fileTreeDnd.ts`, `utils/fileTreeDnd.test.ts`.

### Graph Node Size Controls
Settings -> Graph Nodes section with Overall (proportional scaling of icon + label + padding), Label size (6-24px, default 11), and Label padding (0-12px, default 3) sliders plus Reset button; `buildGraphStylesheet(opts)` function in `graphStyles.ts` parameterizes Cytoscape stylesheet (label font-size, bg-padding, state selector sizes scaled by `baseNodeSize/18`); reactive `useEffect` in GraphView re-applies stylesheet + updates node `data(size)` without full graph rebuild; `nodeLabelSize`/`nodeIconSize`/`nodeLabelBgPadding` in uiStore persisted to localStorage.

### Edit-mode Markdown Prettification
GFM parser extensions enabled (`markdown({ extensions: GFM })` from `@lezer/markdown`); 9 decoration types via `cmMarkdownDecorations.ts` StateField + `cmCheckboxDecorations.ts` StateField: horizontal rules (cursor-aware border-bottom + dimmed text), checkboxes (interactive `<input type="checkbox">` replace widget with click-to-toggle, cursor-aware), blockquotes (accent left border + tinted background), fenced code blocks (background + rounded border container), inline code (background pill via syntax tree walk), strikethrough (HighlightStyle line-through + muted color), image URL dimming (cursor-aware), link markup dimming (cursor-aware brackets + URL), tables (cursor-aware rendered HTML `<table>` widget via block-level `Decoration.replace` when cursor outside table, raw markdown with line decos when cursor inside; `parseMarkdownTable` parser extracts cells/alignments/rows with escaped pipe support and delimiter validation; `TableWidget` renders `<thead>`/`<tbody>` with alignment, zebra striping, inline markdown in cells via `renderInlineMarkdown` with HTML escaping). `scanFencedBlocks` shared utility for fence-tracking state machine; `classifyLines` pure function with cached results on cursor-only moves; checkbox toggle is a normal document edit (dirty + auto-save + CM-undoable). New files: `cmMarkdownDecorations.ts`, `cmCheckboxDecorations.ts`, `cmMarkdownDecorations.test.ts`, `cmCheckboxDecorations.test.ts`.

### Inline File/Folder Rename
Right-click "Rename" in file tree context menu (folders, BrainMap notes, plain files) or F2 keyboard shortcut triggers inline `<input>` editing in the tree item; `InlineRenameInput` component with `resolvedRef` guard preventing Enter+blur / Escape+blur double-fire; `computeRenamePath` handles three file types (folders=no ext, `.md` notes=ensure `.md` + strip double, plain files=preserve original ext + strip double); `validateRenameName` checks empty/separators/dot-prefix/duplicates; `executeMoveOrRename` shared helper extracted from DnD move (API call, graph reload, tab/editor/graph/home note sync, undo push); folder rename updates `treeExpandedFolders`, `hasBeenExpanded`, and `emptyFolders` with prefix-based replacement for descendants; undo via existing `move-note`/`move-folder` action kinds; `existingPaths` duplicate detection includes graph nodes, empty folders, and workspace files. New files: `utils/fileTreeRename.ts`, `utils/fileTreeRename.test.ts`.

### Live File Tree Updates
All mutating Tauri commands (`create_node`, `update_node`, `delete_node`, `create_link`, `delete_link`, `delete_folder`, `write_raw_note`, `create_plain_file`) now emit `"brainmap://workspace-event"` topology-changed events directly after mutations, using a shared `emit_topology_event` helper in `watcher.rs`; the file watcher debounce reduced from 2s to 1s; watcher extended to also track non-`.md` file changes via new `"files-changed"` event type; frontend `applyTopologyDiff` in `graphDiff.ts` handles both event types with edge deduplication as safety net; removed all manual/optimistic graph updates from `CreateNoteDialog`, `LinksEditor`, `FileTreePanel`, `editorStore`, and `undoStore` -- the single event pathway is: backend emit -> `App.tsx` listener -> `graphStore.applyEvent()` -> `applyTopologyDiff()` -> Zustand re-render; `graphStore.createNote()` method removed; `handle_write_raw_note` returns `GraphDiff` for event emission; `NodeDto` TypeScript type extended with optional `tags` field; `move_note`/`move_folder` still use `loadTopology()` reload (event-based update deferred to follow-up); `create_folder` uses `emptyFolders` UIStore mechanism (pure filesystem op, no graph impact).

### Table Auto-formatting
`formatMarkdownTables(text)` in `tableFormatter.ts` aligns all markdown tables on save (pads columns to max width, preserves alignment colons, handles escaped pipes, skips fenced code blocks); `formatTable(lines)` formats a single table; `isTableFormatted(lines)` checks if already formatted; auto-format runs in `editorStore.saveNote()` before API call; "Format Table" hover button on unformatted table widgets (appears on hover, click formats in-place via `EditorView.domEventHandlers` with `posAtDOM` + line scanning, undoable); `parseCells`/`parseAlignment`/`DELIM_CELL_RE` exported from `tableFormatter.ts` as canonical location (used by both formatter and `cmMarkdownDecorations.ts`). New files: `tableFormatter.ts`, `tableFormatter.test.ts`.

---

130 Rust tests + 592 Vitest unit tests.
