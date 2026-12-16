import { describe, it, expect, afterEach, vi } from "vitest";
import { within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { foldable, language } from "@codemirror/language";
import { diagnosticCount, forceLinting } from "@codemirror/lint";
import { latexSupport } from "./cmLatex";
import { LATEX_TEST_OPTIONS } from "./latexFixtures";
import { LATEX_SCAN_MAX_CHARS, latexDocField, latexDocOf } from "./cmLatexState";
import { latexLanguage } from "./cmLatexLanguage";
import { EMPTY_LATEX_DOC } from "./latexScan";
import { log } from "../../utils/logger";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

describe("latexSupport", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
    vi.clearAllMocks();
  });

  function mount(doc: string): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [latexSupport(LATEX_TEST_OPTIONS)] }),
      parent: document.body,
    });
    return view;
  }

  it("installs the LaTeX language and the structure of the document", () => {
    const v = mount("\\section{A}\n\\begin{itemize}\n\\item x\n\\end{itemize}");

    expect(v.state.facet(language)).toBe(latexLanguage);
    expect(v.state.field(latexDocField).sections.map((s) => s.title)).toEqual(["A"]);
    expect(v.state.field(latexDocField).environments.map((e) => e.name)).toEqual(["itemize"]);
  });

  it("rescans when the document changes and not otherwise", () => {
    const v = mount("\\section{A}");
    const before = v.state.field(latexDocField);

    v.dispatch({ selection: { anchor: 3 } });
    expect(v.state.field(latexDocField)).toBe(before);

    v.dispatch({ changes: { from: v.state.doc.length, insert: "\n\\section{B}" } });
    expect(v.state.field(latexDocField).sections.map((s) => s.title)).toEqual(["A", "B"]);
  });

  it("offers a fold where the fold rules say so", () => {
    const v = mount("\\begin{itemize}\n\\item x\n\\end{itemize}\nplain");
    const first = v.state.doc.line(1);
    const last = v.state.doc.line(4);

    expect(foldable(v.state, first.from, first.to)).toEqual({ from: first.to, to: v.state.doc.line(2).to });
    expect(foldable(v.state, last.from, last.to)).toBeNull();
  });

  it("uses the LaTeX bracket list, without the backtick and the dollar sign", () => {
    const v = mount("x");

    expect(v.state.languageDataAt("closeBrackets", 0)[0]).toEqual({ brackets: ["(", "[", "{"] });
    expect(v.state.languageDataAt("commentTokens", 0)[0]).toEqual({ line: "%" });
  });

  it("keeps its bracket list ahead of editor-wide language data placed before it", () => {
    view = new EditorView({
      state: EditorState.create({
        doc: "x",
        extensions: [
          EditorState.languageData.of(() => [{ closeBrackets: { brackets: ["(", "[", "{", "`"] } }]),
          latexSupport(LATEX_TEST_OPTIONS),
        ],
      }),
      parent: document.body,
    });

    expect(view.state.languageDataAt("closeBrackets", 0)[0]).toEqual({ brackets: ["(", "[", "{"] });
  });

  it("shows a fold marker on each line that can fold", () => {
    const v = mount("\\section{A}\n\\begin{itemize}\n\\item x\n\\end{itemize}\nplain");

    expect(within(v.dom).getAllByTitle("Fold line")).toHaveLength(2);
  });

  it("marks the editor element, which scopes the LaTeX styles", () => {
    expect(mount("x").dom.classList.contains("cm-latex")).toBe(true);
  });

  it("does not scan a document over the limit, and says so in the log once", () => {
    const v = mount(`\\section{A}\n${"x".repeat(LATEX_SCAN_MAX_CHARS)}`);

    expect(v.state.field(latexDocField)).toBe(EMPTY_LATEX_DOC);
    v.dispatch({ changes: { from: 0, insert: " " } });
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith("editor::latex", expect.any(String), expect.objectContaining({ limit: LATEX_SCAN_MAX_CHARS }));
  });

  it("does not log for a document under the limit", () => {
    mount("\\section{A}");

    expect(log.info).not.toHaveBeenCalled();
  });
});

describe("latexSupport, by kind of file", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  const BROKEN = "\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n\\end{document}";

  /** Mounts the editor and waits for the lint run it starts, whose result arrives asynchronously. */
  async function mountAs(options: Partial<typeof LATEX_TEST_OPTIONS>): Promise<EditorView> {
    view = new EditorView({
      state: EditorState.create({ doc: BROKEN, extensions: [latexSupport({ ...LATEX_TEST_OPTIONS, ...options })] }),
      parent: document.body,
    });
    forceLinting(view);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return view;
  }

  const buildMarkers = (v: EditorView) => within(v.dom).queryAllByRole("button", { name: "Build PDF", hidden: true });

  it("checks a document and shows its build marker", async () => {
    const v = await mountAs({});

    expect(diagnosticCount(v.state)).toBe(1);
    expect(buildMarkers(v)).toHaveLength(1);
  });

  it("checks a read-only document too", async () => {
    const v = await mountAs({ readOnly: true });

    expect(diagnosticCount(v.state)).toBe(1);
    expect(buildMarkers(v)).toHaveLength(1);
  });

  /** The environment commands that carry the pair highlight. The syntax
   * colors split each command into several elements, so the match is on the
   * whole text of the element that wraps them. */
  function highlighted(v: EditorView): string[] {
    return within(v.contentDOM)
      .queryAllByText((_text, el) => /^\\(begin|end)\{document\}$/.test(el?.textContent ?? ""))
      .filter((el) => el.classList.contains("cm-latex-environment-match"))
      .map((el) => el.textContent ?? "");
  }

  it.each([
    ["a document", {}],
    ["a read-only document", { readOnly: true }],
    ["a package or class file", { document: false }],
  ])("highlights both ends of the environment the cursor is in, in %s", async (_label, options) => {
    const v = await mountAs(options);

    v.dispatch({ selection: { anchor: BROKEN.indexOf("\\begin{document}") + 2 } });

    expect(highlighted(v)).toEqual(["\\begin{document}", "\\end{document}"]);
  });

  /** Cmd+click on the reference in a file whose first line is its label. */
  async function cmdClickReference(options: Partial<typeof LATEX_TEST_OPTIONS>): Promise<number> {
    const text = "\\label{a}\n\nSee \\ref{a}.";
    view = new EditorView({
      state: EditorState.create({
        doc: text, selection: { anchor: text.length }, extensions: [latexSupport({ ...LATEX_TEST_OPTIONS, ...options })],
      }),
      parent: document.body,
    });
    Object.assign(view, { posAtCoords: () => text.indexOf("\\ref{a}") + 5 });
    view.contentDOM.dispatchEvent(new MouseEvent("click", { clientX: 5, clientY: 5, bubbles: true, cancelable: true, metaKey: true }));
    return view.state.selection.main.head;
  }

  it("follows a Cmd+click in a document, read-only or not, and not in a package or class file", async () => {
    expect(await cmdClickReference({})).toBe(7);
    view!.destroy();
    expect(await cmdClickReference({ readOnly: true })).toBe(7);
    view!.destroy();
    // Left at the end of the text, where the cursor was put.
    expect(await cmdClickReference({ document: false })).toBe(23);
  });

  it("leaves a package or class file unchecked and without a build marker", async () => {
    const v = await mountAs({ document: false });

    expect(diagnosticCount(v.state)).toBe(0);
    expect(buildMarkers(v)).toHaveLength(0);
  });
});

describe("latexDocOf", () => {
  it("is the empty structure for an editor without LaTeX support", () => {
    expect(latexDocOf(EditorState.create({ doc: "\\section{A}" }))).toBe(EMPTY_LATEX_DOC);
  });
});
