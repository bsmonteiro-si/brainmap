import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";
import type { EditorView } from "@codemirror/view";
import { language } from "@codemirror/language";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({}),
}));

import { MarkdownEditor } from "./MarkdownEditor";
import { latexDocField } from "./cmLatexState";
import { latexLanguage } from "./cmLatexLanguage";
import { useUIStore } from "../../stores/uiStore";

/** Mounts the editor and returns the CodeMirror view it created. */
function mountEditor(props: { notePath: string; raw?: boolean; content?: string; readOnly?: boolean }): EditorView {
  let view: EditorView | null = null;
  render(
    <MarkdownEditor
      notePath={props.notePath}
      content={props.content ?? "\\section{A}\n\\begin{itemize}\n\\item x\n\\end{itemize}"}
      onChange={() => {}}
      onViewReady={(v) => { if (v) view = v; }}
      raw={props.raw}
      readOnly={props.readOnly}
    />,
  );
  if (!view) throw new Error("editor view was not created");
  return view;
}

describe("MarkdownEditor, LaTeX wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["book/main.tex", "style/custom.sty", "CLASS.CLS"])("gives a raw %s file the LaTeX support", (path) => {
    const view = mountEditor({ notePath: path, raw: true });

    expect(view.state.facet(language)).toBe(latexLanguage);
    expect(view.state.field(latexDocField, false)?.sections.map((s) => s.title)).toEqual(["A"]);
  });

  it("auto-closes the LaTeX brackets only, and keeps the backtick for other raw files", () => {
    const tex = mountEditor({ notePath: "main.tex", raw: true });
    const txt = mountEditor({ notePath: "notes.txt", raw: true });

    expect(tex.state.languageDataAt("closeBrackets", 0)[0]).toEqual({ brackets: ["(", "[", "{"] });
    expect(txt.state.languageDataAt("closeBrackets", 0)[0]).toEqual({ brackets: ["(", "[", "{", "`"] });
  });

  it("gives it to a read-only LaTeX file too", () => {
    const view = mountEditor({ notePath: "main.tex", raw: true, readOnly: true });

    expect(view.state.field(latexDocField, false)).toBeDefined();
  });

  it.each(["notes.txt", "data.json", "refs.bib"])("leaves a raw %s file without it", (path) => {
    const view = mountEditor({ notePath: path, raw: true });

    expect(view.state.field(latexDocField, false)).toBeUndefined();
    expect(view.state.facet(language)).toBeNull();
  });

  it("leaves a markdown note without it, even one whose name ends in .tex", () => {
    const view = mountEditor({ notePath: "Concepts/odd.tex", content: "# Title" });

    expect(view.state.field(latexDocField, false)).toBeUndefined();
    expect(view.state.facet(language)).not.toBe(latexLanguage);
  });
});

describe("MarkdownEditor, list indents", () => {
  const before = useUIStore.getState();

  afterEach(() => {
    vi.unstubAllGlobals();
    useUIStore.setState({
      editorFontFamily: before.editorFontFamily,
      editorFontSize: before.editorFontSize,
      uiZoom: before.uiZoom,
    });
  });

  it("measures list indents in the editor font at the zoomed size", () => {
    const measuredIn: string[] = [];
    class FakeCanvas {
      getContext() {
        let font = "";
        return {
          get font() { return font; },
          set font(value: string) { font = value; },
          measureText: (text: string) => { measuredIn.push(font); return { width: text.length }; },
        };
      }
    }
    vi.stubGlobal("OffscreenCanvas", FakeCanvas);
    useUIStore.setState({ editorFontFamily: "Test Font", editorFontSize: 14, uiZoom: 1.5 });

    mountEditor({ notePath: "Concepts/list.md", content: "- item" });

    expect(measuredIn).toContain("21px Test Font");
  });
});
