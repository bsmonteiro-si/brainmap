import { describe, it, expect, afterEach } from "vitest";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { readScrollAnchor, restoreScrollAnchor, scrollAnchorOf, trackEditorViewport } from "./editorScroll";
import { useEditorStore, syncEditorViewport } from "../../stores/editorStore";

const DOC = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join("\n");

const views: EditorView[] = [];
function makeView(): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state: EditorState.create({ doc: DOC }), parent });
  views.push(view);
  return view;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

afterEach(() => {
  for (const view of views.splice(0)) {
    view.dom.parentElement?.remove();
    view.destroy();
  }
});

describe("editor scroll anchor", () => {
  it("records the line block at the top of the view and its offset", () => {
    const view = makeView();
    const blockTop = view.lineBlockAt(view.state.doc.line(120).from).top;
    view.scrollDOM.scrollTop = blockTop + 3;

    const anchor = readScrollAnchor(view);
    expect(anchor.pos).toBe(view.state.doc.line(120).from);
    expect(anchor.offset).toBe(-3);
  });

  it("scrolls a new view of the same document back to the anchor's line", async () => {
    const first = makeView();
    first.scrollDOM.scrollTop = first.lineBlockAt(first.state.doc.line(250).from).top - 4;
    const anchor = readScrollAnchor(first);

    const second = makeView();
    restoreScrollAnchor(second, anchor);
    await nextFrame();

    expect(readScrollAnchor(second)).toEqual(anchor);
  });

  it("leaves a view at the top for the top anchor", async () => {
    const view = makeView();
    restoreScrollAnchor(view, { pos: 0, offset: 0 });
    await nextFrame();
    expect(view.scrollDOM.scrollTop).toBe(0);
  });

  it("clamps an anchor past the end of a shorter document", async () => {
    const view = makeView();
    restoreScrollAnchor(view, { pos: DOC.length + 500, offset: 0 });
    await nextFrame();
    expect(readScrollAnchor(view).pos).toBe(view.state.doc.line(view.state.doc.lines).from);
  });
});

describe("scrollAnchorOf and trackEditorViewport", () => {
  afterEach(() => {
    useEditorStore.getState().clear();
  });

  it("reports the restore target until the view first scrolls", () => {
    const view = makeView();
    const target = { pos: view.state.doc.line(300).from, offset: -2 };
    restoreScrollAnchor(view, target);

    expect(scrollAnchorOf(view)).toEqual(target);
  });

  it("reports the live position once the view has scrolled", () => {
    const view = makeView();
    restoreScrollAnchor(view, { pos: 0, offset: 0 });
    view.scrollDOM.scrollTop = view.lineBlockAt(view.state.doc.line(90).from).top;
    view.scrollDOM.dispatchEvent(new Event("scroll"));

    expect(scrollAnchorOf(view)).toEqual({ pos: view.state.doc.line(90).from, offset: 0 });
  });

  it("reports the last position after the view is destroyed", () => {
    const view = makeView();
    restoreScrollAnchor(view, { pos: 0, offset: 0 });
    view.scrollDOM.scrollTop = view.lineBlockAt(view.state.doc.line(90).from).top;
    view.scrollDOM.dispatchEvent(new Event("scroll"));
    const before = scrollAnchorOf(view);

    view.dom.parentElement?.remove();
    view.destroy();

    expect(before.pos).toBe(view.state.doc.line(90).from);
    expect(scrollAnchorOf(view)).toEqual(before);
  });

  it("registers the view for the buffer's tab, so a snapshot of the store carries its position", () => {
    useEditorStore.setState({ isUntitledTab: true, untitledTabId: "untitled-1" });
    const view = makeView();
    const target = { pos: view.state.doc.line(40).from, offset: 0 };
    restoreScrollAnchor(view, target);
    view.dispatch({ selection: { anchor: 25 } });

    trackEditorViewport(view);
    syncEditorViewport();

    expect(useEditorStore.getState().scroll).toEqual(target);
    expect(useEditorStore.getState().cursorPos).toBe(25);
  });
});
