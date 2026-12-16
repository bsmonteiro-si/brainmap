import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const mockBuildTexPdf = vi.fn();

vi.mock("../../utils/texBuild", () => ({
  buildTexPdf: (path: string) => mockBuildTexPdf(path),
}));

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

import { TexEditorActions } from "./TexEditorActions";
import { latexSupport } from "./cmLatex";
import { LATEX_TEST_OPTIONS } from "./latexFixtures";

describe("TexEditorActions", () => {
  let view: EditorView | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  function mountEditor(doc: string): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [latexSupport(LATEX_TEST_OPTIONS)] }),
      parent: document.body,
    });
    return view;
  }

  function renderActions(getView: () => EditorView | null = () => view) {
    render(<TexEditorActions path="book/main.tex" getView={getView} />);
  }

  function outlineButton() {
    return screen.getByRole("button", { name: "Document outline" });
  }

  // The editor in the same DOM shows the titles too, so entries are found as buttons.
  function entry(title: string) {
    return screen.queryByRole("button", { name: title });
  }

  it("builds the open file when Build PDF is clicked", () => {
    renderActions();

    fireEvent.click(screen.getByRole("button", { name: "Build PDF" }));

    expect(mockBuildTexPdf).toHaveBeenCalledWith("book/main.tex");
  });

  it("lists the sections of the editor's document when the outline opens", () => {
    mountEditor("\\section{One}\ntext\n\\subsection{Two}\n\\section{Three}");
    renderActions();

    expect(entry("One")).toBeNull();
    fireEvent.click(outlineButton());

    expect(screen.getAllByRole("button").map((b) => b.textContent).slice(-3)).toEqual(["One", "Two", "Three"]);
    expect(outlineButton().getAttribute("aria-expanded")).toBe("true");
  });

  it("indents entries from the shallowest level the document uses", () => {
    mountEditor("\\subsection{Top}\n\\subsubsection{Nested}\n\\subsection{Also top}");
    renderActions();

    fireEvent.click(outlineButton());

    const indent = (title: string) => parseFloat(entry(title)!.style.paddingLeft);
    expect(indent("Nested")).toBeGreaterThan(indent("Top"));
    expect(indent("Top")).toBe(indent("Also top"));
  });

  it("reads the document as it is when the outline opens, not as it was at render", () => {
    const v = mountEditor("\\section{Old}");
    renderActions();

    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: "\\section{New}" } });
    fireEvent.click(outlineButton());

    expect(entry("New")).not.toBeNull();
    expect(entry("Old")).toBeNull();
  });

  it("moves the cursor to the section and closes the outline", () => {
    const text = "\\section{One}\ntext\n\\section{Two}";
    const v = mountEditor(text);
    renderActions();

    fireEvent.click(outlineButton());
    fireEvent.click(entry("Two")!);

    expect(v.state.selection.main.head).toBe(text.indexOf("\\section{Two}"));
    expect(entry("One")).toBeNull();
  });

  it("goes to where the section is now when the document changed while the outline was open", () => {
    const v = mountEditor("\\section{One}\n\\section{Two}");
    renderActions();
    fireEvent.click(outlineButton());

    v.dispatch({ changes: { from: 0, insert: "a new first line\n" } });
    fireEvent.click(entry("Two")!);

    expect(v.state.selection.main.head).toBe(v.state.doc.toString().indexOf("\\section{Two}"));
  });

  it("closes on a second click of its button and stays open on a click inside the list", () => {
    mountEditor("\\section{One}");
    renderActions();

    fireEvent.click(outlineButton());
    fireEvent.mouseDown(entry("One")!);
    expect(entry("One")).not.toBeNull();

    fireEvent.click(outlineButton());
    expect(entry("One")).toBeNull();
  });

  it("names a section that has an empty title", () => {
    mountEditor("\\section{}\ntext");
    renderActions();

    fireEvent.click(outlineButton());

    expect(entry("(untitled)")).not.toBeNull();
  });

  it("says so when the document has no sections", () => {
    mountEditor("just text");
    renderActions();

    fireEvent.click(outlineButton());

    expect(screen.getByText("No sections found")).toBeTruthy();
  });

  it("shows an empty outline when there is no editor yet", () => {
    renderActions(() => null);

    fireEvent.click(outlineButton());

    expect(screen.getByText("No sections found")).toBeTruthy();
  });

  it("closes the outline on a click outside it", () => {
    mountEditor("\\section{One}");
    renderActions();
    fireEvent.click(outlineButton());

    expect(entry("One")).not.toBeNull();

    fireEvent.mouseDown(document.body);

    expect(entry("One")).toBeNull();
  });
});
