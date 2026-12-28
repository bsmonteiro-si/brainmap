import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { forceParsing, language } from "@codemirror/language";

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
import { markdownDecorations, TableWidget } from "./cmMarkdownDecorations";
import { imageDecorations } from "./cmImageDecorations";
import { markdownLanguageExtensions } from "./cmMarkdownDisplay";
import { formatMarkdownTables } from "./tableFormatter";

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
    useWorkspaceStore.setState({ info: { name: "One", root: "/one", node_count: 0, edge_count: 0, read_failures: [] } });
    const views: EditorView[] = [];
    render(editor("long.md", views));
    scrollDown(views[0]);

    act(() => useWorkspaceStore.setState({ info: { name: "Two", root: "/two", node_count: 0, edge_count: 0, read_failures: [] } }));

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

describe("MarkdownEditor, content sync after a save", () => {
  afterEach(cleanup);

  function mountSynced(content: string) {
    const views: EditorView[] = [];
    const onChange = vi.fn();
    const element = (body: string) => (
      <MarkdownEditor notePath="note.md" content={body} onChange={onChange} onViewReady={(v) => { if (v) views.push(v); }} />
    );
    const { rerender } = render(element(content));
    return { view: views[0], onChange, sync: (body: string) => rerender(element(body)) };
  }

  const intro = Array.from({ length: 50 }, (_, i) => `Line ${i + 1}`).join("\n");

  it("keeps the cursor in the cell being edited when the save formats the table", () => {
    const body = `${intro}\n\n|Name|B|\n|-|-|\n|x|second cell|\n|longer name|y|\n\nEnd`;
    const { view, sync } = mountSynced(body);
    const cursor = body.indexOf("second") + 3;
    view.dispatch({ selection: { anchor: cursor } });

    const formatted = formatMarkdownTables(body);
    expect(formatted).not.toBe(body);
    sync(formatted);

    expect(view.state.doc.toString()).toBe(formatted);
    expect(view.state.selection.main.head).toBe(formatted.indexOf("second") + 3);
  });

  it("does not report synced content as an edit", () => {
    const { view, onChange, sync } = mountSynced("one");

    sync("one two");

    expect(view.state.doc.toString()).toBe("one two");
    expect(onChange).not.toHaveBeenCalled();
    view.dispatch({ changes: { from: 0, insert: "x" } });
    expect(onChange).toHaveBeenCalledWith("xone two");
  });

  it("does not report a CRLF file as edited when it opens", () => {
    const { view, onChange } = mountSynced("one\r\ntwo");

    expect(view.state.doc.toString()).toBe("one\ntwo");
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("MarkdownEditor, tables when a file opens", () => {
  afterEach(cleanup);

  const table = "| Head | B |\n|---|---|\n| cell | y |";

  function open(content: string, restoreCursorPos = 0): EditorView {
    const views: EditorView[] = [];
    render(
      <MarkdownEditor
        notePath="note.md"
        content={content}
        onChange={() => {}}
        onViewReady={(v) => { if (v) views.push(v); }}
        restoreCursorPos={restoreCursorPos}
      />,
    );
    return views[0];
  }

  /** Start positions of the tables shown as widgets. */
  function renderedTables(view: EditorView): number[] {
    const found: number[] = [];
    for (const source of view.state.facet(EditorView.decorations)) {
      if (typeof source === "function") continue;
      source.between(0, view.state.doc.length, (from, _to, deco) => {
        if (deco.spec.widget instanceof TableWidget) found.push(from);
      });
    }
    return found;
  }

  it("renders a table far below the start of a long file", () => {
    const content = `${"Some paragraph text.\n\n".repeat(1000)}${table}\n`;

    expect(renderedTables(open(content))).toEqual([content.indexOf("| Head")]);
  });

  it("renders the table the restored cursor is in, until the user moves or edits", () => {
    const content = `Intro\n\n${table}\n\nEnd`;
    const view = open(content, content.indexOf("cell"));
    expect(view.state.selection.main.head).toBe(content.indexOf("cell"));
    expect(renderedTables(view)).toEqual([7]);

    view.dispatch({ selection: { anchor: content.indexOf("cell") } });
    expect(renderedTables(view)).toEqual([]);

    view.dispatch({ selection: { anchor: 0 } });
    expect(renderedTables(view)).toEqual([7]);
  });

  it("updates tables and images when the background parser reaches them", () => {
    const content = `${"Some paragraph text.\n\n".repeat(1000)}![alt](pic.png)\n\n${table}\n`;
    const state = EditorState.create({
      doc: content,
      extensions: [...markdownLanguageExtensions({ isDark: false, codeTheme: "auto" }), markdownDecorations(), imageDecorations("note.md")],
    });
    const view = new EditorView({ state });
    const blockWidgets = () => view.state.facet(EditorView.decorations).reduce(
      (n, source) => n + (typeof source === "function" ? 0 : source.size), 0);
    const before = blockWidgets();

    forceParsing(view, content.length, 5000);

    expect(renderedTables(view)).toHaveLength(1);
    // The dimmed image URL, the image preview and the table.
    expect(blockWidgets() - before).toBe(3);
    view.destroy();
  });

  it("renders a table on the first line of a file", () => {
    expect(renderedTables(open(`${table}\n\nEnd`))).toEqual([0]);
  });
});
