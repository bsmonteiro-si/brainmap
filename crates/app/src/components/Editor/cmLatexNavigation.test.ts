import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const mockApi = {
  readPlainFile: vi.fn(async (path: string) => ({ path, body: `% ${path}`, binary: false })),
  writeLog: vi.fn(async () => {}),
};

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

import { useEditorStore } from "../../stores/editorStore";
import { useUndoStore } from "../../stores/undoStore";
import { latexNavigation, latexNavigationTargetAt, resolveTexInput } from "./cmLatexNavigation";
import { latexDocField } from "./cmLatexState";
import { scanLatex } from "./latexScan";

const FILES = ["book/main.tex", "book/sections/one.tex", "book/sections/two.tex", "book/intro.tex", "top.tex", "book/data.csv", "book/sections/deep/three.tex"];

describe("resolveTexInput", () => {
  it.each([
    ["book/main.tex", "sections/one", "book/sections/one.tex"],
    ["book/main.tex", "sections/one.tex", "book/sections/one.tex"],
    ["book/main.tex", "./intro", "book/intro.tex"],
    ["book/main.tex", "../top", "top.tex"],
    // TeX resolves against the root document's directory, a parent of the section file's.
    ["book/sections/one.tex", "sections/two", "book/sections/two.tex"],
    ["book/sections/one.tex", "intro", "book/intro.tex"],
    ["book/sections/deep/three.tex", "sections/one", "book/sections/one.tex"],
    ["book/sections/one.tex", "top", "top.tex"],
  ])("from %s, %s is %s", (current, target, expected) => {
    expect(resolveTexInput(current, target, FILES)).toBe(expected);
  });

  it("prefers the file nearest to the open one", () => {
    expect(resolveTexInput("a/b/main.tex", "x", ["x.tex", "a/x.tex", "a/b/x.tex", "a/b/main.tex"])).toBe("a/b/x.tex");
  });

  it("finds a file that is named without the .tex the command adds", () => {
    expect(resolveTexInput("book/main.tex", "data.csv", FILES)).toBe("book/data.csv");
  });

  it("prefers the name with .tex over a file with the bare name", () => {
    expect(resolveTexInput("main.tex", "x", ["main.tex", "x", "x.tex"])).toBe("x.tex");
    expect(resolveTexInput("main.tex", "x", ["main.tex", "x"])).toBe("x");
  });

  it("ignores letter case when no path matches exactly", () => {
    const files = ["book/main.tex", "book/Sections/One.tex", "book/sections/two.TEX"];

    expect(resolveTexInput("book/main.tex", "sections/one", files)).toBe("book/Sections/One.tex");
    expect(resolveTexInput("book/main.tex", "sections/two", files)).toBe("book/sections/two.TEX");
    expect(resolveTexInput("book/main.tex", "sections/one", [...files, "book/sections/one.tex"])).toBe("book/sections/one.tex");
    expect(resolveTexInput("book/main.tex", "Sections/TWO", files)).toBe("book/sections/two.TEX");
    expect(resolveTexInput("book/main.tex", "MAIN", files)).toBeNull();
  });

  it("is null for a file that is not in the workspace, and never the open file itself", () => {
    expect(resolveTexInput("book/main.tex", "missing", FILES)).toBeNull();
    expect(resolveTexInput("book/main.tex", "main", FILES)).toBeNull();
    expect(resolveTexInput("book/main.tex", "../../../etc/passwd", FILES)).toBeNull();
  });
});

describe("latexNavigationTargetAt", () => {
  const text = "\\input{sections/one} and \\ref{sec:a}, \\cref{eq:b, fig:c} % \\ref{no}\n\\include{two}";
  const doc = scanLatex(text);
  const at = (needle: string, offset = 1) => latexNavigationTargetAt(doc, text.indexOf(needle) + offset);

  it("is the file of an input command anywhere inside its argument", () => {
    expect(at("sections/one")).toEqual({ kind: "input", path: "sections/one" });
    expect(at("sections/one", "sections/one".length)).toEqual({ kind: "input", path: "sections/one" });
    expect(at("two")).toEqual({ kind: "input", path: "two" });
  });

  it("is the label of the reference the position is in, one name of a list", () => {
    expect(at("sec:a")).toEqual({ kind: "reference", name: "sec:a" });
    expect(at("fig:c")).toEqual({ kind: "reference", name: "fig:c" });
  });

  it("is null on the command name, in plain text and in a comment", () => {
    expect(at("\\input")).toBeNull();
    expect(at("and")).toBeNull();
    expect(at("no}")).toBeNull();
  });
});

describe("latexNavigation in an editor", () => {
  const FILES = ["book/main.tex", "book/sections/one.tex"];
  const TEXT = "\\label{sec:a}\nA paragraph.\n\nSee \\ref{sec:a} and \\ref{gone}.\n\\input{sections/one}\n\\input{nope}";
  let view: EditorView | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    useUndoStore.setState({ toastMessage: null });
  });

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  function mount(): EditorView {
    view = new EditorView({
      state: EditorState.create({
        doc: TEXT,
        selection: { anchor: TEXT.length },
        extensions: [latexDocField, latexNavigation({ path: "book/main.tex", workspaceFiles: () => FILES })],
      }),
      parent: document.body,
    });
    return view;
  }

  /** A click at the position of `needle`. jsdom has no layout, so the view is
   * told which position the pointer is on. */
  function clickOn(v: EditorView, needle: string, init: MouseEventInit): MouseEvent {
    const pos = TEXT.indexOf(needle) + 1;
    Object.assign(v, { posAtCoords: () => pos });
    const event = new MouseEvent("click", { clientX: 5, clientY: 5, bubbles: true, cancelable: true, ...init });
    v.contentDOM.dispatchEvent(event);
    return event;
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

  it.each([
    ["Cmd", { metaKey: true }],
    ["Ctrl", { ctrlKey: true }],
  ])("moves to the label on a %s+click on a reference", (_label, init) => {
    const v = mount();

    const event = clickOn(v, "sec:a} and", init);

    expect(v.state.selection.main.head).toBe(TEXT.indexOf("sec:a"));
    expect(event.defaultPrevented).toBe(true);
  });

  it("moves to a label given as an option when no \\label has the name", () => {
    const text = "\\begin{theorem}[label=thm:a]\nT\n\\end{theorem}\n\nSee \\ref{thm:a}.";
    view = new EditorView({
      state: EditorState.create({
        doc: text, selection: { anchor: text.length },
        extensions: [latexDocField, latexNavigation({ path: "book/main.tex", workspaceFiles: () => FILES })],
      }),
      parent: document.body,
    });
    Object.assign(view, { posAtCoords: () => text.indexOf("thm:a}.") + 1 });

    view.contentDOM.dispatchEvent(new MouseEvent("click", { clientX: 5, clientY: 5, bubbles: true, cancelable: true, metaKey: true }));

    expect(view.state.selection.main.head).toBe(text.indexOf("thm:a"));
  });

  it("leaves a click without the modifier alone", () => {
    const v = mount();

    const event = clickOn(v, "sec:a} and", {});

    expect(v.state.selection.main.head).toBe(TEXT.length);
    expect(event.defaultPrevented).toBe(false);
    expect(useUndoStore.getState().toastMessage).toBeNull();
  });

  it("leaves a Cmd+click on plain text alone", () => {
    const v = mount();

    const event = clickOn(v, "paragraph", { metaKey: true });

    expect(v.state.selection.main.head).toBe(TEXT.length);
    expect(event.defaultPrevented).toBe(false);
  });

  it("says so when the label is not in the file, and stays where it was", () => {
    const v = mount();

    clickOn(v, "gone", { metaKey: true });

    expect(useUndoStore.getState().toastMessage).toBe("No \\label{gone} in this file");
    expect(v.state.selection.main.head).toBe(TEXT.length);
  });

  it("opens the file of an input command", async () => {
    const v = mount();

    clickOn(v, "sections/one", { metaKey: true });
    await settle();

    expect(useEditorStore.getState().activePlainFile?.path).toBe("book/sections/one.tex");
    expect(useUndoStore.getState().toastMessage).toBeNull();
  });

  it("says so when the file is not in the workspace, and opens nothing", async () => {
    const v = mount();

    clickOn(v, "nope", { metaKey: true });
    await settle();

    expect(useUndoStore.getState().toastMessage).toBe("File not found in the workspace: nope");
    expect(mockApi.readPlainFile).not.toHaveBeenCalled();
  });

  it("shows the pointer only while the modifier is held over a target", () => {
    const v = mount();
    Object.assign(v, { posAtCoords: () => TEXT.indexOf("sec:a} and") + 1 });
    const pointing = () => v.dom.classList.contains("cm-cmd-link-hover");

    v.contentDOM.dispatchEvent(new MouseEvent("mousemove", { clientX: 5, clientY: 5, bubbles: true, metaKey: true }));
    expect(pointing()).toBe(true);

    v.contentDOM.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", bubbles: true }));
    expect(pointing()).toBe(false);
  });
});
