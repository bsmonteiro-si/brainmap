import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { latexDocOf } from "./cmLatexState";
import type { LatexDoc, Range } from "./latexScan";

const MATCH = Decoration.mark({ class: "cm-latex-environment-match" });

/** The `\begin{...}` and `\end{...}` of the innermost matched environment
 * whose `\begin` or `\end` holds `pos`, or null. */
export function environmentPairAt(latex: LatexDoc, pos: number): [Range, Range] | null {
  let found: [Range, Range] | null = null;
  // Sorted by where they begin, so the last hit is the innermost.
  for (const { begin, end } of latex.environments) {
    if (begin.from > pos) break;
    const inBegin = pos >= begin.from && pos <= begin.to;
    const inEnd = pos >= end.from && pos <= end.to;
    if (inBegin || inEnd) found = [begin, end];
  }
  return found;
}

function buildDecorations(view: EditorView): DecorationSet {
  const { main, ranges } = view.state.selection;
  const builder = new RangeSetBuilder<Decoration>();
  if (ranges.length === 1 && main.empty) {
    const pair = environmentPairAt(latexDocOf(view.state), main.head);
    if (pair) for (const range of pair) builder.add(range.from, range.to, MATCH);
  }
  return builder.finish();
}

/** With the cursor in a `\begin{...}` or an `\end{...}`, marks both. */
export function latexPairHighlight(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet) this.decorations = buildDecorations(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
