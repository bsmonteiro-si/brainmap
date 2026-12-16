import { describe, it, expect, afterEach } from "vitest";
import { within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { latexSupport } from "./cmLatex";
import { LATEX_TEST_OPTIONS } from "./latexFixtures";
import { latexStyledText, styledTextRanges } from "./cmLatexStyledText";
import { latexDocField } from "./cmLatexState";
import { scanLatex } from "./latexScan";

const WHOLE = [{ from: 0, to: 1_000_000 }];

function kinds(text: string, visible = WHOLE) {
  return styledTextRanges(scanLatex(text), visible).map((r) => [r.kind, text.slice(r.from, r.to)]);
}

describe("styledTextRanges", () => {
  it("lists each style and section titles in document order", () => {
    expect(kinds("\\section{Title}\n\\textbf{b} \\emph{i} \\underline{u} \\texttt{m}")).toEqual([
      ["section", "Title"], ["bold", "b"], ["italic", "i"], ["underline", "u"], ["mono", "m"],
    ]);
  });

  it("puts an outer range before the ranges nested in it", () => {
    expect(kinds("\\textbf{a \\emph{b} c}")).toEqual([["bold", "a \\emph{b} c"], ["italic", "b"]]);
  });

  it("leaves out ranges outside the visible part", () => {
    const text = "\\textbf{first}\n\n\\textbf{second}";

    expect(kinds(text, [{ from: text.indexOf("second"), to: text.length }])).toEqual([["bold", "second"]]);
  });

  it("leaves out empty arguments and empty titles", () => {
    expect(kinds("\\textbf{} \\section{} \\emph{x}")).toEqual([["italic", "x"]]);
  });
});

describe("latexStyledText in an editor", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  function mount(doc: string): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [latexDocField, latexStyledText()] }),
      parent: document.body,
    });
    return view;
  }

  /** Whether the editor shows `text` in an element carrying the style class. */
  function isMarked(v: EditorView, text: string, className: string): boolean {
    return within(v.contentDOM).queryAllByText(text).some((el) => el.classList.contains(className));
  }

  it("marks the styled text", () => {
    const v = mount("\\textbf{bold} and \\emph{slanted}");

    expect(isMarked(v, "bold", "cm-latex-bold")).toBe(true);
    expect(isMarked(v, "slanted", "cm-latex-italic")).toBe(true);
    expect(isMarked(v, "slanted", "cm-latex-bold")).toBe(false);
  });

  it("keeps working when an argument becomes empty and is filled again", () => {
    const v = mount("\\textbf{x} \\emph{keep}");

    v.dispatch({ changes: { from: 8, to: 9 } });
    expect(v.state.doc.toString()).toBe("\\textbf{} \\emph{keep}");
    expect(isMarked(v, "keep", "cm-latex-italic")).toBe(true);

    v.dispatch({ changes: { from: 8, insert: "again" } });
    expect(isMarked(v, "again", "cm-latex-bold")).toBe(true);
    expect(isMarked(v, "keep", "cm-latex-italic")).toBe(true);
  });

  it("mounts inside the full LaTeX support", () => {
    view = new EditorView({
      state: EditorState.create({
        doc: "\\section{Intro}\n\\textbf{}",
        extensions: [latexSupport(LATEX_TEST_OPTIONS)],
      }),
      parent: document.body,
    });

    expect(isMarked(view, "Intro", "cm-latex-section-title")).toBe(true);
  });
});
