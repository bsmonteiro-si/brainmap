# LaTeX editor follow-ups

The editor support for `.tex` files is modeled on the TeXiFy plugin for IntelliJ and lands in three stages (`docs/06-architecture.md` § LaTeX editor support). Stages 1 (reading) and 2 (typing) landed on 2026-12-15.

## Stage still to land

- Stage 3, checking and navigating: structural lint (unmatched `\begin`/`\end`, unbalanced braces, duplicate labels, references without a label), Cmd+click on `\input` and `\ref`, `\begin`/`\end` pair highlight, math preview on hover with KaTeX, a build marker in the gutter.

## Left out of the three stages

- Symbol folding (`\alpha` shown as α), a formatter, rename refactoring for labels and environments, word count.
- SyncTeX forward and inverse search between the editor and the PDF.
- `.bib` files: highlighting, and citation keys taken from them. Labels, citation keys and macros defined in other files of the same project.
- Labels in the outline; comment-block folding.
- LaTeX-aware spell check. The native spell check follows the user's setting and underlines command names; lint underlines (stage 3) will look similar.
- `\iffalse ... \fi` blocks and user-defined verbatim environments (`\lstnewenvironment`) are read as normal text.
- `\begin` hidden behind a conditional or closed by an `\endX` macro can show as an unclosed environment once lint lands.
- A setting to turn these features off, and a note in the UI when a document is over the scan limit (today only the log says so).
- Highlighting for other plain file types (`.json`, `.py`, ...), which still open uncolored.
- Fold rules on unusual structure (found in the stage 1 code review, none of them throws): a section inside an unclosed environment that is nested in a matched one folds past the outer `\end`; a section fold can hide a `\begin{frame}` and leave its `\end` visible; a title or a `\begin` whose braces close on a later line is partly hidden by its own fold.
- No test renders `EditorPanel` for a `.tex` file, so the `isTexFile` gate that mounts `TexEditorActions` is only covered by the isolated-app check.
- Left from the stage 1 review of the scanner and the tokenizer: `\titlespacing*\section{0pt}` (a sectioning command passed without braces) shows as a section titled "0pt"; `${NAME}` placeholders inside `\includegraphics{...}` open math in the scanner but not in the tokenizer; `scanLatex` (about 350 lines) and the tokenizer's `token` (about 140) are long single functions.
- Left from the stage 2 review: `\input{}` completion offers paths relative to the open file, which is wrong for a section file in a subdirectory (latexmk runs in the root document's directory); Tab pressed while a completion query is still pending, or in the first moment after the popup opens, indents the line; Enter with the cursor inside the braces of `\begin{name}` breaks the line inside the braces; Enter after a `\begin` typed above existing content puts the `\end` right below it, above that content; a hard-wrapped `\item` line gets a new `\item` on Enter (Shift+Enter avoids it).
- Left from the second stage 2 review: Backspace between the two signs of an existing `$$` display delimiter removes both; typing `a}{b}` by hand through `\frac{|}{}` leaves `\frac{a}{b}{}` (the snippet's second pair stays); the `}` step-over is off while the document has any brace problem.
