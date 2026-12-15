import { describe, it, expect, afterEach, vi } from "vitest";
import { EditorState, Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { foldAll, foldCode, foldedRanges, unfoldAll } from "@codemirror/language";
import { latexFoldRange, latexFolding } from "./cmLatexFold";
import { latexDocField } from "./cmLatexState";
import { scanLatex } from "./latexScan";

/** The text hidden when the line holding `marker` is folded, or null. */
function folded(lines: string[], marker: string): string | null {
  const text = lines.join("\n");
  const doc = Text.of(lines);
  const line = doc.lineAt(text.indexOf(marker));
  const range = latexFoldRange(doc, scanLatex(text), line.from);
  return range ? text.slice(range.from, range.to) : null;
}

describe("latexFoldRange, environments", () => {
  it("hides the body of an environment and keeps its end line", () => {
    expect(folded(["\\begin{itemize}", "  \\item a", "  \\item b", "\\end{itemize}", "after"], "\\begin")).toBe(
      "\n  \\item a\n  \\item b",
    );
  });

  it("leaves trailing blank lines of the body out of the fold", () => {
    expect(folded(["\\begin{center}", "x", "", "\\end{center}"], "\\begin")).toBe("\nx");
  });

  it("folds nothing for an environment on one line or with an empty body", () => {
    expect(folded(["\\begin{a}x\\end{a}", "y"], "\\begin")).toBeNull();
    expect(folded(["\\begin{a}", "\\end{a}"], "\\begin")).toBeNull();
    expect(folded(["\\begin{a}", "", "\\end{a}"], "\\begin")).toBeNull();
  });

  it("folds nothing for an environment that is never closed", () => {
    expect(folded(["\\begin{a}", "x", "y"], "\\begin")).toBeNull();
  });

  it("folds the inner environment from its own line", () => {
    expect(folded(["\\begin{a}", "\\begin{b}", "x", "\\end{b}", "\\end{a}"], "\\begin{b}")).toBe("\nx");
  });

  it("folds a verbatim environment", () => {
    expect(folded(["\\begin{verbatim}", "$ {", "\\end{verbatim}"], "\\begin")).toBe("\n$ {");
  });
});

describe("latexFoldRange, sections", () => {
  it("hides a section up to the next one of the same level", () => {
    expect(folded(["\\section{A}", "one", "two", "\\section{B}", "three"], "\\section{A}")).toBe("\none\ntwo");
  });

  it("includes deeper sections and stops at a higher one", () => {
    expect(
      folded(["\\subsection{A}", "one", "\\subsubsection{A1}", "two", "\\section{B}"], "\\subsection{A}"),
    ).toBe("\none\n\\subsubsection{A1}\ntwo");
  });

  it("runs to the end of the document, without trailing blank lines", () => {
    expect(folded(["\\section{A}", "one", "two", "", ""], "\\section{A}")).toBe("\none\ntwo");
  });

  it("stops before \\end{document}", () => {
    expect(folded(["\\begin{document}", "\\section{A}", "one", "", "\\end{document}"], "\\section{A}")).toBe("\none");
  });

  it("stops before the end of the environment the section sits in", () => {
    expect(
      folded(["\\begin{frame}", "\\section{A}", "one", "\\end{frame}", "outside", "\\section{B}"], "\\section{A}"),
    ).toBe("\none");
  });

  it("folds a section that shares its line with another command", () => {
    expect(folded(["\\phantomsection\\section*{A}\\label{a}", "one", "\\section{B}"], "\\phantomsection")).toBe("\none");
  });

  it("folds nothing for a section with no content", () => {
    expect(folded(["\\section{A}", "\\section{B}", "x"], "\\section{A}")).toBeNull();
    expect(folded(["\\section{A}", "", "\\section{B}"], "\\section{A}")).toBeNull();
    expect(folded(["\\section{A}"], "\\section{A}")).toBeNull();
  });

  it("does not fold at a sectioning command used as an argument", () => {
    expect(folded(["\\titleformat{\\section}{\\Large}{}{1em}{}", "x", "y"], "\\titleformat")).toBeNull();
  });
});

describe("latexFoldRange, preamble", () => {
  it("hides the preamble from the \\documentclass line", () => {
    expect(
      folded(["\\documentclass{article}", "\\usepackage{a}", "\\usepackage{b}", "", "\\begin{document}", "x", "\\end{document}"], "\\documentclass"),
    ).toBe("\n\\usepackage{a}\n\\usepackage{b}");
  });

  it("folds nothing without a preamble or without \\begin{document}", () => {
    expect(folded(["\\documentclass{article}", "\\begin{document}", "x", "\\end{document}"], "\\documentclass")).toBeNull();
    expect(folded(["\\documentclass{article}", "\\usepackage{a}"], "\\documentclass")).toBeNull();
  });
});

describe("latexFoldRange, lines without structure", () => {
  const LINES = [
    "\\documentclass{article}", "\\usepackage{a}", "plain preamble line", "\\begin{document}",
    "\\section{A}", "plain", "more", "\\begin{itemize}", "\\item x", "\\end{itemize}",
    "\\section{B}", "tail", "\\end{document}",
  ];

  it.each(["plain preamble line", "\\usepackage{a}", "plain", "more", "\\item x", "\\end{itemize}", "tail"])(
    "folds nothing on the line %s, although structure surrounds it",
    (marker) => {
      expect(folded(LINES, marker)).toBeNull();
    },
  );

  it("folds the second environment on a line when the first one ends on that line", () => {
    expect(folded(["\\begin{a}x\\end{a} \\begin{b}", "body", "\\end{b}"], "\\begin{a}")).toBe("\nbody");
  });
});

describe("latexFolding in an editor", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
    vi.restoreAllMocks();
  });

  function mount(doc: string): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [latexDocField, latexFolding()] }),
      parent: document.body,
    });
    return view;
  }

  function foldCount(v: EditorView): number {
    let count = 0;
    foldedRanges(v.state).between(0, v.state.doc.length, () => { count++; });
    return count;
  }

  const DOC = "\\section{A}\n\\begin{itemize}\n\\item x\n\\end{itemize}\ntext\n\\section{B}\nmore\nend";

  it("folds a line once, however often the fold command runs on it", () => {
    // CodeMirror reports a thrown fold range through console.error and carries on.
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const v = mount(DOC);
    v.dispatch({ selection: { anchor: 0 } });

    expect(foldCode(v)).toBe(true);
    foldCode(v);
    foldCode(v);

    expect(foldCount(v)).toBe(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it("folds everything twice in a row and unfolds again without an error", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const v = mount(DOC);

    foldAll(v);
    const afterFirst = foldCount(v);
    foldAll(v);

    expect(afterFirst).toBeGreaterThan(0);
    expect(foldCount(v)).toBe(afterFirst);
    unfoldAll(v);
    expect(foldCount(v)).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });
});
