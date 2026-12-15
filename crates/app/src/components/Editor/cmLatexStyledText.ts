import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { latexDocOf } from "./cmLatexState";
import type { LatexDoc, Range } from "./latexScan";

// The classes change weight, slant, decoration or family only: never size or
// spacing, so line heights and mouse hit-testing stay as they are.
const MARKS = {
  bold: Decoration.mark({ class: "cm-latex-bold" }),
  italic: Decoration.mark({ class: "cm-latex-italic" }),
  underline: Decoration.mark({ class: "cm-latex-underline" }),
  mono: Decoration.mark({ class: "cm-latex-mono" }),
  section: Decoration.mark({ class: "cm-latex-section-title" }),
} as const;

export type StyledTextKind = keyof typeof MARKS;

export interface StyledTextRange extends Range {
  kind: StyledTextKind;
}

/** The non-empty styled ranges that touch one of `visible`, sorted by start. */
export function styledTextRanges(latex: LatexDoc, visible: readonly Range[]): StyledTextRange[] {
  const touchesVisible = (range: Range) => visible.some((v) => range.from < v.to && range.to > v.from);
  const ranges: StyledTextRange[] = [];
  for (const { style, range } of latex.styled) {
    if (range.to > range.from && touchesVisible(range)) ranges.push({ kind: style, ...range });
  }
  for (const { titleRange } of latex.sections) {
    if (titleRange.to > titleRange.from && touchesVisible(titleRange)) ranges.push({ kind: "section", ...titleRange });
  }
  return ranges.sort((a, b) => a.from - b.from || b.to - a.to);
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const range of styledTextRanges(latexDocOf(view.state), view.visibleRanges)) {
    builder.add(range.from, range.to, MARKS[range.kind]);
  }
  return builder.finish();
}

/** Shows `\textbf`, `\textit`, `\emph`, `\underline`, `\texttt` arguments and
 * section titles in the style they produce. */
export function latexStyledText(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) this.decorations = buildDecorations(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
