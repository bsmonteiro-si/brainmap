import { acceptCompletion, completionStatus, moveCompletionSelection, selectedCompletion } from "@codemirror/autocomplete";
import { isolateHistory } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { EditorSelection, Prec, type EditorState, type Extension, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap, type Command } from "@codemirror/view";
import { latexDocOf } from "./cmLatexState";
import { VERBATIM_ENVIRONMENTS, isCursorInOpaque, isOpaqueAt, type LatexDoc } from "./latexScan";

/** Whether the character at `pos` is escaped by an odd run of backslashes before it. */
function isEscaped(text: string, pos: number): boolean {
  let backslashes = 0;
  for (let i = pos - 1; i >= 0 && text[i] === "\\"; i--) backslashes++;
  return backslashes % 2 === 1;
}

/** How far back a paragraph is read when looking for an open `$`. */
const MAX_PARAGRAPH_LINES = 200;

/**
 * Whether `pos` is inside math opened by `$` earlier in its paragraph: an odd
 * number of unescaped `$` between the start of the paragraph and `pos`,
 * comments and verbatim not counted. Inline math may wrap over lines, so one
 * line is not enough.
 */
export function isInsideDollarMath(state: EditorState, latex: LatexDoc, pos: number): boolean {
  let line = state.doc.lineAt(pos);
  let start = line.from;
  for (let read = 1; line.number > 1 && read < MAX_PARAGRAPH_LINES; read++) {
    const previous = state.doc.line(line.number - 1);
    if (/^[ \t]*$/.test(previous.text)) break;
    line = previous;
    start = line.from;
  }
  const text = state.doc.sliceString(start, pos);
  let dollars = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "$" && !isEscaped(text, i) && !isOpaqueAt(latex, start + i)) dollars++;
  }
  return dollars % 2 === 1;
}

const BEFORE_WHICH_A_PAIR_FITS = /^(?:$|[\s)\]}.,;:!?])/;

const typed = (changes: TransactionSpec["changes"], cursor: number): TransactionSpec => ({
  changes, selection: EditorSelection.cursor(cursor), userEvent: "input.type",
});

/**
 * What typing `text` over `[from, to)` does in a LaTeX document when it is not
 * plain insertion, or null to leave it to the editor.
 *
 * - An opening bracket right after a backslash is inserted alone: `\{` is a
 *   brace character, not an open group.
 * - `}` in front of a `}` steps over it when every brace in the document has
 *   its partner, since a new one could only be a stray. This is what lets the
 *   user type through the braces a completion inserted.
 * - `$` wraps a selection, steps over the `$` that closes the math the cursor
 *   is in, opens a pair outside math, and is inserted alone otherwise (after a
 *   backslash, in a comment or verbatim, or to close math by hand).
 */
export function latexInput(state: EditorState, from: number, to: number, text: string): TransactionSpec | null {
  if (text.length !== 1) return null;
  const line = state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  const after = state.doc.sliceString(to, Math.min(state.doc.lineAt(to).to, to + 1));
  const escaped = isEscaped(`${before}${text}`, before.length);

  if (text === "{" || text === "[" || text === "(") {
    return escaped ? typed({ from, to, insert: text }, from + 1) : null;
  }
  const latex = latexDocOf(state);
  // In a comment or verbatim, every character is itself.
  if (escaped || isCursorInOpaque(latex, from, line.from)) return null;
  if (text === "}") {
    const balanced = !latex.problems.some((p) => p.kind === "unclosed-brace" || p.kind === "unmatched-brace");
    return from === to && after === "}" && balanced ? typed(undefined, from + 1) : null;
  }
  if (text !== "$") return null;

  if (from !== to) {
    return {
      changes: [{ from, insert: "$" }, { from: to, insert: "$" }],
      selection: EditorSelection.range(from + 1, to + 1),
      userEvent: "input.type",
    };
  }
  if (isInsideDollarMath(state, latex, from)) {
    return after === "$" ? typed(undefined, from + 1) : null;
  }
  return BEFORE_WHICH_A_PAIR_FITS.test(after) ? typed({ from, insert: "$$" }, from + 1) : null;
}

/** Backspace between the two signs of an empty `$$` pair removes both, as it
 * does for the brackets the editor pairs. */
export function latexBackspace(state: EditorState): TransactionSpec | null {
  const { main, ranges } = state.selection;
  if (ranges.length !== 1 || !main.empty || state.readOnly) return null;
  const head = main.head;
  const line = state.doc.lineAt(head);
  if (head - line.from < 1 || state.doc.sliceString(head - 1, head + 1) !== "$$") return null;
  const latex = latexDocOf(state);
  const lineBefore = line.text.slice(0, head - line.from);
  if (isEscaped(lineBefore, lineBefore.length - 1) || isCursorInOpaque(latex, head, line.from)) return null;
  // The first sign must be an opener, not the closer of earlier math.
  if (isInsideDollarMath(state, latex, head - 1)) return null;
  return { changes: { from: head - 1, to: head + 1 }, selection: EditorSelection.cursor(head - 1), userEvent: "delete.backward" };
}

// `\begin{name}` and its arguments (one level of nested braces) at the end of the text.
const BEGIN_AT_LINE_END = /\\begin\{([^{}\s]+)\}(?:\[[^\]]*\]|\{(?:[^{}]|\{[^{}]*\})*\})*[ \t]*$/;
const LIST_ENVIRONMENT = /^(?:itemize|enumerate|description)\*?$/;
// An `\item`, an optional label, then text. The label alone is not text.
const ITEM_WITH_TEXT = /^([ \t]*)\\item(?![a-zA-Z@])(?:[ \t]*\[[^\]]*\])?[ \t]*(?!\[)\S/;

/** A single cursor at the end of its line (trailing blanks allowed), or null. */
function cursorAtLineEnd(state: EditorState): { head: number; line: ReturnType<EditorState["doc"]["lineAt"]> } | null {
  const { main, ranges } = state.selection;
  if (ranges.length !== 1 || !main.empty || state.readOnly) return null;
  const line = state.doc.lineAt(main.head);
  return line.text.slice(main.head - line.from).trim() === "" ? { head: main.head, line } : null;
}

/**
 * Enter after a `\begin{name}` that has no `\end`: an empty line and the
 * `\end{name}`, with the cursor on the empty line. The line is indented,
 * except in a verbatim environment, where the indent would print.
 * `\begin{document}` is closed only when nothing follows it, because
 * everything after `\end{document}` is ignored.
 */
export function latexEnterAfterBegin(state: EditorState): TransactionSpec | null {
  const at = cursorAtLineEnd(state);
  if (!at) return null;
  const { head, line } = at;
  const begin = BEGIN_AT_LINE_END.exec(line.text.slice(0, head - line.from));
  if (!begin) return null;
  const latex = latexDocOf(state);
  // The \begin itself must be markup. The cursor after it may sit at the start
  // of opaque text: an unclosed verbatim is opaque to the end of the document.
  if (isOpaqueAt(latex, line.from + begin.index)) return null;
  const name = begin[1];
  if (!latex.problems.some((p) => p.kind === "unclosed-begin" && p.name === name)) return null;
  if (name === "document" && state.doc.sliceString(line.to).trim() !== "") return null;

  const indent = /^[ \t]*/.exec(line.text)![0];
  const inner = VERBATIM_ENVIRONMENTS.has(name) ? "\n" : `\n${indent}${state.facet(indentUnit)}`;
  return {
    changes: { from: head, to: line.to, insert: `${inner}\n${indent}\\end{${name}}` },
    selection: EditorSelection.cursor(head + inner.length),
    userEvent: "input",
    scrollIntoView: true,
  };
}

/** The name of the innermost environment around `pos`, closed or still open. */
function environmentAround(latex: LatexDoc, pos: number): string | null {
  let innermost: { name: string; from: number } | null = null;
  for (const { name, begin, end } of latex.environments) {
    if (begin.from > pos) break;
    if (begin.to <= pos && pos <= end.from && (!innermost || begin.from > innermost.from)) innermost = { name, from: begin.from };
  }
  for (const problem of latex.problems) {
    if (problem.kind !== "unclosed-begin" || problem.range.to > pos) continue;
    if (!innermost || problem.range.from > innermost.from) innermost = { name: problem.name ?? "", from: problem.range.from };
  }
  return innermost?.name ?? null;
}

/**
 * Enter in a list (`itemize`, `enumerate`, `description`):
 * - at the end of an `\item` line that has text, the next line starts with `\item`;
 * - on a line that holds only the `\item ` a continuation left behind, right
 *   below another item, the `\item` is removed, which ends the list.
 * An `\item` typed by hand, or one with a label, is left alone.
 */
export function latexEnterInList(state: EditorState): TransactionSpec | null {
  const at = cursorAtLineEnd(state);
  if (!at) return null;
  const { head, line } = at;
  const latex = latexDocOf(state);
  if (isCursorInOpaque(latex, head, line.from)) return null;
  const environment = environmentAround(latex, head);
  if (environment === null || !LIST_ENVIRONMENT.test(environment)) return null;

  const withText = ITEM_WITH_TEXT.exec(line.text);
  if (withText) {
    const insert = `\n${withText[1]}\\item `;
    return {
      changes: { from: head, to: line.to, insert },
      selection: EditorSelection.cursor(head + insert.length),
      userEvent: "input",
      scrollIntoView: true,
    };
  }
  const leftByContinuation = /^[ \t]*\\item $/.test(line.text) && line.number > 1 &&
    /^[ \t]*\\item(?![a-zA-Z@])/.test(state.doc.line(line.number - 1).text);
  if (!leftByContinuation) return null;
  return {
    changes: { from: line.from, to: line.to },
    selection: EditorSelection.cursor(line.from),
    userEvent: "delete",
    // Its own undo step: undo brings the `\item` back and nothing else.
    annotations: isolateHistory.of("full"),
  };
}

function command(rule: (state: EditorState) => TransactionSpec | null): Command {
  return (view) => {
    const spec = rule(view.state);
    if (!spec) return false;
    view.dispatch(spec);
    return true;
  };
}

/** Tab takes the first completion when the popup is open and nothing is
 * selected yet (the popup opens without a selection, so that Enter stays a
 * newline). */
const acceptFirstCompletion: Command = (view) => {
  if (completionStatus(view.state) !== "active") return false;
  if (!selectedCompletion(view.state)) moveCompletionSelection(true)(view);
  return acceptCompletion(view);
};

/** Pairing, automatic `\end` and `\item`, and Tab for completion. Shift+Enter
 * stays the editor's plain newline. */
export function latexTyping(): Extension {
  return [
    // Before closeBrackets, which would pair a bracket typed after a backslash.
    Prec.high(
      EditorView.inputHandler.of((view, from, to, text) => {
        if (view.state.readOnly || view.state.selection.ranges.length !== 1) return false;
        const spec = latexInput(view.state, from, to, text);
        if (!spec) return false;
        view.dispatch(spec);
        return true;
      }),
    ),
    // With the completion and snippet key maps, which are at this precedence:
    // inside a snippet with the popup open, Tab takes the completion first.
    Prec.highest(keymap.of([{ key: "Tab", run: acceptFirstCompletion }])),
    Prec.high(
      keymap.of([
        { key: "Enter", run: command(latexEnterAfterBegin) },
        { key: "Enter", run: command(latexEnterInList) },
        { key: "Backspace", run: command(latexBackspace) },
      ]),
    ),
  ];
}
