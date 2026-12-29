import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { StateField, type EditorState, type Extension } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { EM_DASH, findEmDashes } from "../../utils/emDash";
import { scanCallouts } from "./cmCalloutDecorations";

/** Syntax whose text is shown as written, besides what `findEmDashes` leaves
 * out on its own. */
const VERBATIM = new Set([
  "InlineCode", "FencedCode", "CodeBlock", "LinkReference", "HTMLBlock", "HTMLTag",
  "CommentBlock", "HeaderMark", "TableDelimiter",
]);

class EmDashWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-em-dash";
    span.textContent = EM_DASH;
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const emDash = Decoration.replace({ widget: new EmDashWidget() });
/** Gives a dash that is in the file the same width as one drawn for `--`. */
const wideDash = Decoration.mark({ class: "cm-em-dash" });

function isVerbatim(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, 1); node.parent; node = node.parent) {
    if (VERBATIM.has(node.name)) return true;
    if (node.name === "Blockquote" && /^>\s*\[!math\]/.test(state.sliceDoc(node.from, node.from + 20))) return true;
  }
  return false;
}

/** Positions of the `--` shown as a dash, in document order. */
export function scanEmDashes(state: EditorState): number[] {
  const found: number[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    for (const at of findEmDashes(line.text)) {
      if (!isVerbatim(state, line.from + at)) found.push(line.from + at);
    }
  }
  if (found.length === 0) return found;
  const math = scanCallouts(state.doc).filter((c) => c.type === "math");
  return found.filter((pos) => !math.some((c) => pos >= c.headerFrom && pos <= c.closingLineTo));
}

/** Positions of the em dashes in the text, in document order. Not those in code
 * or in a table's source, where the columns line up. */
export function scanWrittenEmDashes(state: EditorState): number[] {
  const found: number[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    for (let at = line.text.indexOf(EM_DASH); at >= 0; at = line.text.indexOf(EM_DASH, at + 1)) {
      const pos = line.from + at;
      if (!isVerbatim(state, pos) && !isInTable(state, pos)) found.push(pos);
    }
  }
  return found;
}

function isInTable(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, 1); node.parent; node = node.parent) {
    if (node.name === "Table") return true;
  }
  return false;
}

interface Positions { hyphens: number[]; written: number[] }
interface EmDashes { positions: Positions; cursorLine: number; decos: DecorationSet }

function scan(state: EditorState): Positions {
  return { hyphens: scanEmDashes(state), written: scanWrittenEmDashes(state) };
}

function build(state: EditorState, positions: Positions): EmDashes {
  const line = state.doc.lineAt(state.selection.main.head);
  const decos = [
    ...positions.hyphens.filter((pos) => pos < line.from || pos > line.to).map((pos) => emDash.range(pos, pos + 2)),
    ...positions.written.map((pos) => wideDash.range(pos, pos + 1)),
  ];
  return { positions, cursorLine: line.number, decos: Decoration.set(decos, true) };
}

/** Shows `--` as an em dash, except on the cursor's line, like the arrows. */
export function emDashDecorations(): Extension {
  return StateField.define<EmDashes>({
    create: (state) => build(state, scan(state)),
    update(value, tr) {
      if (tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState)) {
        return build(tr.state, scan(tr.state));
      }
      const cursorLine = tr.state.doc.lineAt(tr.state.selection.main.head).number;
      return cursorLine === value.cursorLine ? value : build(tr.state, value.positions);
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decos),
  });
}
