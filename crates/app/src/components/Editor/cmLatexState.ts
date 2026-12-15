import { StateField, type EditorState } from "@codemirror/state";
import { EMPTY_LATEX_DOC, scanLatex, type LatexDoc } from "./latexScan";

/** Documents longer than this are highlighted but not scanned: the scan runs
 * on every edit. Measured costs are in `docs/06-architecture.md`
 * § LaTeX editor support. */
export const LATEX_SCAN_MAX_CHARS = 1_000_000;

function scan(state: EditorState): LatexDoc {
  return state.doc.length > LATEX_SCAN_MAX_CHARS ? EMPTY_LATEX_DOC : scanLatex(state.doc.toString());
}

/** The structure of the open LaTeX document. Features read this and never
 * scan the text themselves. */
export const latexDocField = StateField.define<LatexDoc>({
  create: scan,
  update: (value, tr) => (tr.docChanged ? scan(tr.state) : value),
});

/** The structure of the document in `state`, or the empty one when the editor
 * has no LaTeX support. */
export function latexDocOf(state: EditorState): LatexDoc {
  return state.field(latexDocField, false) ?? EMPTY_LATEX_DOC;
}
