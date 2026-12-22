import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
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
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { scrollAnchorOf } from "./editorScroll";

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

describe("MarkdownEditor, scroll position", () => {
  const before = useUIStore.getState();

  const content = Array.from({ length: 400 }, (_, i) => `Line ${i + 1}`).join("\n");
  const workspaceBefore = useWorkspaceStore.getState().info;

  afterEach(() => {
    cleanup();
    useUIStore.setState({ editorFontSize: before.editorFontSize });
    useWorkspaceStore.setState({ info: workspaceBefore });
  });

  function editor(notePath: string, views: EditorView[]) {
    return (
      <MarkdownEditor
        notePath={notePath}
        content={content}
        onChange={() => {}}
        onViewReady={(v) => { if (v) views.push(v); }}
        restoreScroll={{ pos: 0, offset: 0 }}
        restoreCursorPos={0}
      />
    );
  }

  function scrollDown(view: EditorView) {
    view.scrollDOM.scrollTop = view.lineBlockAt(view.state.doc.line(200).from).top;
    view.scrollDOM.dispatchEvent(new Event("scroll"));
  }

  it("does not carry the position to another file's view", () => {
    const views: EditorView[] = [];
    const { rerender } = render(editor("long.md", views));
    scrollDown(views[0]);

    rerender(editor("other.md", views));

    expect(views).toHaveLength(2);
    expect(scrollAnchorOf(views[1])).toEqual({ pos: 0, offset: 0 });
  });

  it("does not carry the position to the same path in another workspace", () => {
    useWorkspaceStore.setState({ info: { name: "One", root: "/one", node_count: 0, edge_count: 0 } });
    const views: EditorView[] = [];
    render(editor("long.md", views));
    scrollDown(views[0]);

    act(() => useWorkspaceStore.setState({ info: { name: "Two", root: "/two", node_count: 0, edge_count: 0 } }));

    expect(views).toHaveLength(2);
    expect(scrollAnchorOf(views[1])).toEqual({ pos: 0, offset: 0 });
  });

  it("keeps the current position and cursor when a setting recreates the view", () => {
    const views: EditorView[] = [];
    render(editor("long.md", views));
    const first = views[0];
    const line = first.state.doc.line(200);
    first.scrollDOM.scrollTop = first.lineBlockAt(line.from).top;
    first.scrollDOM.dispatchEvent(new Event("scroll"));
    first.dispatch({ selection: { anchor: line.from + 2 } });
    const position = scrollAnchorOf(first);
    expect(position.pos).toBeGreaterThan(0);

    act(() => useUIStore.setState({ editorFontSize: before.editorFontSize + 1 }));

    // The new view is being restored to the old view's position (jsdom has no
    // layout to check where it lands; editorScroll.test.ts covers the restore).
    expect(views).toHaveLength(2);
    const second = views[1];
    expect(scrollAnchorOf(second)).toEqual(position);
    expect(second.state.selection.main.head).toBe(line.from + 2);
  });
});
