import { describe, it, expect, afterEach } from "vitest";
import { within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { environmentPairAt, latexPairHighlight } from "./cmLatexPairHighlight";
import { latexDocField } from "./cmLatexState";
import { scanLatex } from "./latexScan";

const TEXT = "\\begin{a}\n\\begin{b} body \\end{b}\n\\end{a} tail \\begin{open}";

function pairAt(needle: string, offset = 2): string[] | null {
  const pair = environmentPairAt(scanLatex(TEXT), TEXT.indexOf(needle) + offset);
  return pair ? pair.map((r) => TEXT.slice(r.from, r.to)) : null;
}

describe("environmentPairAt", () => {
  it("is the \\begin and \\end of the environment whose \\begin holds the position", () => {
    expect(pairAt("\\begin{a}")).toEqual(["\\begin{a}", "\\end{a}"]);
  });

  it("is the same pair from the \\end", () => {
    expect(pairAt("\\end{a}")).toEqual(["\\begin{a}", "\\end{a}"]);
  });

  it("is the inner pair inside the outer environment", () => {
    expect(pairAt("\\begin{b}")).toEqual(["\\begin{b}", "\\end{b}"]);
    expect(pairAt("\\end{b}")).toEqual(["\\begin{b}", "\\end{b}"]);
  });

  it("counts both ends of the command", () => {
    expect(pairAt("\\begin{a}", 0)).not.toBeNull();
    expect(pairAt("\\begin{a}", "\\begin{a}".length)).not.toBeNull();
  });

  it("is null in the body, in the text after, and in a \\begin that has no \\end", () => {
    expect(pairAt("body")).toBeNull();
    expect(pairAt("tail")).toBeNull();
    expect(pairAt("\\begin{open}")).toBeNull();
  });
});

describe("latexPairHighlight in an editor", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  function marked(v: EditorView): string[] {
    return within(v.contentDOM)
      .queryAllByText(/\\(begin|end)\{/)
      .filter((el) => el.classList.contains("cm-latex-environment-match"))
      .map((el) => el.textContent ?? "");
  }

  it("marks both commands while the cursor is in one of them, and nothing elsewhere", () => {
    view = new EditorView({
      state: EditorState.create({ doc: TEXT, extensions: [latexDocField, latexPairHighlight()] }),
      parent: document.body,
    });

    view.dispatch({ selection: { anchor: TEXT.indexOf("\\end{a}") + 2 } });
    expect(marked(view)).toEqual(["\\begin{a}", "\\end{a}"]);

    view.dispatch({ selection: { anchor: TEXT.indexOf("tail") } });
    expect(marked(view)).toEqual([]);
  });

  it("marks nothing for a range selection", () => {
    view = new EditorView({
      state: EditorState.create({ doc: TEXT, extensions: [latexDocField, latexPairHighlight()] }),
      parent: document.body,
    });

    view.dispatch({ selection: { anchor: 0, head: 5 } });

    expect(marked(view)).toEqual([]);
  });
});
