import { afterEach, describe, it, expect } from "vitest";
import { fireEvent, within } from "@testing-library/react";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { forceParsing } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { markdownDecorations } from "./cmMarkdownDecorations";
import { checkboxState, toggledCheckbox } from "./tableCheckboxes";
import { parseCellRanges } from "./tableFormatter";

describe("checkboxState", () => {
  it.each(["✅", "☑", "☑\u{FE0F}", "[x]", "[X]"])("reads %s as checked", (cell) => {
    expect(checkboxState(cell)).toBe(true);
  });

  it.each(["◻", "◻\u{FE0F}", "☐", "⬜", "🔲", "[ ]", "[]"])("reads %s as unchecked", (cell) => {
    expect(checkboxState(cell)).toBe(false);
  });

  it.each(["", "✅ done", "4 ◻", "❌", "[y]", "text"])("does not read %j as a box", (cell) => {
    expect(checkboxState(cell)).toBeNull();
  });
});

describe("toggledCheckbox", () => {
  it("uses the opposite symbol of the nearest context that has one", () => {
    expect(toggledCheckbox("✅", ["| ✅ |", "legend: ◻ pending"])).toBe("◻");
    expect(toggledCheckbox("✅", ["| ☐ |", "legend: ◻ pending"])).toBe("☐");
    expect(toggledCheckbox("◻", ["| ☑ |"])).toBe("☑");
  });

  it("falls back to a default pair", () => {
    expect(toggledCheckbox("✅", [])).toBe("⬜");
    expect(toggledCheckbox("◻", [])).toBe("✅");
    expect(toggledCheckbox("☑", [])).toBe("☐");
    expect(toggledCheckbox("☐", [])).toBe("☑");
  });

  it("keeps brackets as brackets", () => {
    expect(toggledCheckbox("[ ]", ["✅"])).toBe("[x]");
    expect(toggledCheckbox("[X]", ["◻"])).toBe("[ ]");
  });
});

describe("parseCellRanges", () => {
  it("locates each cell's text in the line", () => {
    const line = "  | 🔲 | a \\| b |  | end |";
    const cells = parseCellRanges(line);
    expect(cells.map((c) => c.text)).toEqual(["🔲", "a \\| b", "", "end"]);
    for (const { text, from } of cells) expect(line.slice(from, from + text.length)).toBe(text);
  });
});

describe("clicking a checkbox in a rendered table", () => {
  const views: EditorView[] = [];
  afterEach(() => views.splice(0).forEach((view) => view.destroy()));

  function open(doc: string, { cursor = 0, extra = [] as Extension[] } = {}): EditorView {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: [markdown({ extensions: GFM }), history(), markdownDecorations(), ...extra],
      }),
      parent: document.body,
    });
    views.push(view);
    forceParsing(view, doc.length, 1000);
    return view;
  }
  const boxes = (view: EditorView) => within(view.dom).queryAllByRole<HTMLInputElement>("checkbox");

  const FIRST = "| Status | Title |\n|---|---|\n| ✅ | done |";
  const SECOND = "| Status | Title |\n|---|---|\n| ✅ | one |\n| ◻ | two |";
  const DOC = `Intro\n\n${FIRST}\n\nBetween\n\n${SECOND}\n\nEnd`;

  it("changes only the clicked cell, and undo restores it", () => {
    const view = open(DOC);
    expect(boxes(view).map((b) => b.checked)).toEqual([true, true, false]);

    fireEvent.mouseDown(boxes(view)[2]);
    expect(view.state.doc.toString()).toBe(DOC.replace("| ◻ | two |", "| ✅ | two |"));
    expect(boxes(view).map((b) => b.checked)).toEqual([true, true, true]);

    undo(view);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("unchecks with the symbol the document uses elsewhere", () => {
    const view = open(DOC);
    fireEvent.mouseDown(boxes(view)[0]);
    expect(view.state.doc.toString()).toBe(DOC.replace("| ✅ | done |", "| ◻ | done |"));
  });

  it.each(["◻", "□", "🔲", "[ ]"])("returns to the original text when the only box, %s, is clicked twice", (box) => {
    const doc = `Intro\n\n| Status | Title |\n|---|---|\n| ${box} | only |`;
    const view = open(doc);
    fireEvent.mouseDown(boxes(view)[0]);
    expect(boxes(view)[0].checked).toBe(true);
    fireEvent.mouseDown(boxes(view)[0]);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("keeps the wrapper, and with it the horizontal scroll, across a toggle", () => {
    const view = open(DOC);
    const wrapper = () => within(view.dom).getAllByRole("table")[1].parentElement;
    const before = wrapper();
    fireEvent.mouseDown(boxes(view)[2]);
    expect(wrapper()).toBe(before);
  });

  it("toggles from anywhere in the cell", () => {
    const view = open(DOC);
    fireEvent.mouseDown(boxes(view)[2].closest("td")!);
    expect(view.state.doc.toString()).toContain("| ✅ | two |");
  });

  it("keeps the table rendered when the remembered cursor is in it", () => {
    const view = open(DOC, { cursor: DOC.indexOf("two") });
    fireEvent.mouseDown(boxes(view)[2]);
    expect(within(view.dom).getAllByRole("table")).toHaveLength(2);
  });

  it("ignores other buttons and read-only editors", () => {
    const view = open(DOC);
    fireEvent.mouseDown(boxes(view)[2], { button: 2 });
    expect(view.state.doc.toString()).toBe(DOC);

    const readOnly = open(DOC, { extra: [EditorState.readOnly.of(true)] });
    fireEvent.mouseDown(boxes(readOnly)[2]);
    fireEvent.click(boxes(readOnly)[2]);
    expect(readOnly.state.doc.toString()).toBe(DOC);
    expect(boxes(readOnly)[2].checked).toBe(false);
  });

  it("leaves yes/no comparison tables as text", () => {
    const view = open("Intro\n\n| Feature | A | B |\n|---|---|---|\n| a | ✅ | ✅ |\n| b | ✅ | ❌ |");
    expect(boxes(view)).toHaveLength(0);
    expect(within(view.dom).getAllByText("✅")).toHaveLength(3);
  });
});
