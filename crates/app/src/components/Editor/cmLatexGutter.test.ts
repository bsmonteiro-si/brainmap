import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { fireEvent, within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const mockBuildTexPdf = vi.fn();

vi.mock("../../utils/texBuild", () => ({
  buildTexPdf: (path: string) => mockBuildTexPdf(path),
}));

import { latexBuildGutter } from "./cmLatexGutter";
import { latexDocField } from "./cmLatexState";

describe("latexBuildGutter", () => {
  let view: EditorView | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  function mount(doc: string): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [latexDocField, latexBuildGutter("book/main.tex")] }),
      parent: document.body,
    });
    return view;
  }

  // CodeMirror hides its gutters from assistive technology, so the marker is
  // looked up among hidden elements too.
  function markers(v: EditorView): HTMLElement[] {
    return within(v.dom).queryAllByRole("button", { name: "Build PDF", hidden: true });
  }

  it("shows one marker, for the \\begin{document} line", () => {
    const v = mount("\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}");

    expect(markers(v)).toHaveLength(1);
  });

  it("shows no marker in a file without \\begin{document}", () => {
    expect(markers(mount("\\section{A}\ntext"))).toHaveLength(0);
  });

  it("builds the file when the marker is pressed", () => {
    const v = mount("\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}");

    fireEvent.mouseDown(markers(v)[0]);

    expect(mockBuildTexPdf).toHaveBeenCalledWith("book/main.tex");
  });

  it.each([
    ["the right button", { button: 2 }],
    ["the middle button", { button: 1 }],
    ["Ctrl+click, the context menu on macOS", { button: 0, ctrlKey: true }],
  ])("does not build on %s", (_label, init) => {
    const v = mount("\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}");

    fireEvent.mouseDown(markers(v)[0], init);

    expect(mockBuildTexPdf).not.toHaveBeenCalled();
  });

  it("follows the line when text is added above it, and goes away with it", () => {
    const v = mount("\\begin{document}\nHi\n\\end{document}");

    v.dispatch({ changes: { from: 0, insert: "\\documentclass{article}\n" } });
    expect(markers(v)).toHaveLength(1);

    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: "just text" } });
    expect(markers(v)).toHaveLength(0);
  });
});
