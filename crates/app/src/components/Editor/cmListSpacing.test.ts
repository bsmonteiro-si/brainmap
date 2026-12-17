import { describe, it, expect, vi, afterEach } from "vitest";
import { within } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  listSpacing,
  listLineIndent,
  listTextWidth,
  markerTextWidth,
  buildListLineDecorations,
  createTextMeasurer,
  MAX_HANG_COLS,
  type TextMeasurer,
} from "./cmListSpacing";

/** No canvas, as in jsdom: widths fall back to `ch`. */
const unmeasured: TextMeasurer = () => null;
/** A proportional font: a space is a quarter em, every other character half an em, 0.6 em in bold. */
const proportional: TextMeasurer = (text, bold) =>
  [...text].reduce((em, ch) => em + (ch === " " ? 0.25 : bold ? 0.6 : 0.5), 0);

describe("listLineIndent", () => {
  it("returns null for lines that are not list items", () => {
    expect(listLineIndent("plain paragraph", 4)).toBeNull();
    expect(listLineIndent("-no space", 4)).toBeNull();
    expect(listLineIndent("# heading", 4)).toBeNull();
    expect(listLineIndent("word. then text", 4)).toBeNull();
    expect(listLineIndent("", 4)).toBeNull();
  });

  it("describes a bullet at the top level", () => {
    expect(listLineIndent("- item", 4)).toEqual({ marker: "bullet", cols: 0, typed: " ", markerText: "" });
    expect(listLineIndent("* item", 4)?.marker).toBe("bullet");
    expect(listLineIndent("+ item", 4)?.marker).toBe("bullet");
  });

  it("counts the leading whitespace of nested items in columns", () => {
    expect(listLineIndent("    - item", 4)?.cols).toBe(4);
    expect(listLineIndent("        - item", 4)?.cols).toBe(8);
    expect(listLineIndent("  - item", 4)?.cols).toBe(2);
  });

  it("expands tabs to the tab size", () => {
    expect(listLineIndent("\t- item", 4)?.cols).toBe(4);
    expect(listLineIndent("\t- item", 8)?.cols).toBe(8);
    expect(listLineIndent("  \t- item", 4)?.cols).toBe(4);
  });

  it("reports an ordered marker with its dot", () => {
    expect(listLineIndent("1. item", 4)).toEqual({ marker: "ordered", cols: 0, typed: " ", markerText: "1." });
    expect(listLineIndent("    10. item", 4)).toEqual({ marker: "ordered", cols: 4, typed: " ", markerText: "10." });
  });

  it("covers the lettered and roman markers that nesting with Tab produces", () => {
    expect(listLineIndent("    a. item", 4)).toEqual({ marker: "ordered", cols: 4, typed: " ", markerText: "a." });
    expect(listLineIndent("        iv. item", 4)).toEqual({ marker: "ordered", cols: 8, typed: " ", markerText: "iv." });
  });

  it("treats a parenthesis marker as typed characters, since no widget replaces it", () => {
    expect(listLineIndent("1) item", 4)).toEqual({ marker: "none", cols: 0, typed: "1) ", markerText: "" });
  });

  it("describes a task line by its checkbox", () => {
    expect(listLineIndent("- [ ] task", 4)).toEqual({ marker: "task", cols: 0, typed: " ", markerText: "" });
    expect(listLineIndent("    - [x] task", 4)).toEqual({ marker: "task", cols: 4, typed: " ", markerText: "" });
    expect(listLineIndent("1. [ ] task", 4)?.marker).toBe("task");
  });

  it("reserves no space after a checkbox that has none", () => {
    expect(listLineIndent("- [x]task", 4)?.typed).toBe("");
  });

  it("counts up to four spaces between the marker and the text", () => {
    expect(listLineIndent("-   item", 4)?.typed).toBe("   ");
    expect(listLineIndent("-    item", 4)?.typed).toBe("    ");
    expect(listLineIndent("1.  item", 4)?.typed).toBe("  ");
    expect(listLineIndent("1)  item", 4)?.typed).toBe("1)  ");
    expect(listLineIndent("- [ ]  task", 4)?.typed).toBe("  ");
  });

  it("counts one space when more than four follow the marker", () => {
    expect(listLineIndent("-     item", 4)?.typed).toBe(" ");
    expect(listLineIndent("- [ ]     task", 4)?.typed).toBe(" ");
    const run = " ".repeat(90);
    expect(listLineIndent(`-${run}item`, 4)?.typed).toBe(" ");
    expect(listLineIndent(`1.${run}item`, 4)?.typed).toBe(" ");
    expect(listLineIndent(`1)${run}item`, 4)?.typed).toBe("1) ");
    expect(listLineIndent(`- [ ]${run}task`, 4)?.typed).toBe(" ");
  });
});

describe("listTextWidth", () => {
  it("adds the leading whitespace and the typed characters in em when they can be measured", () => {
    // 4 spaces + 1 space
    expect(listTextWidth(listLineIndent("    - item", 4)!, proportional)).toBe("1.25em");
    // "1) " is two characters and a space
    expect(listTextWidth(listLineIndent("1) item", 4)!, proportional)).toBe("1.25em");
  });

  it("falls back to one ch per character when nothing can be measured", () => {
    expect(listTextWidth(listLineIndent("    - item", 4)!, unmeasured)).toBe("5ch");
    expect(listTextWidth(listLineIndent("1) item", 4)!, unmeasured)).toBe("3ch");
    expect(listTextWidth(listLineIndent("- [x]task", 4)!, unmeasured)).toBe("0ch");
  });

  it("stops adding leading whitespace at the cap", () => {
    const deep = listLineIndent(`${" ".repeat(90)}- item`, 4)!;
    expect(deep.cols).toBe(90);
    expect(listTextWidth(deep, unmeasured)).toBe(`${MAX_HANG_COLS + 1}ch`);
    expect(listTextWidth(deep, proportional)).toBe(`${MAX_HANG_COLS * 0.25 + 0.25}em`);
  });
});

describe("markerTextWidth", () => {
  it("measures the marker in its bold weight", () => {
    expect(markerTextWidth("10.", proportional)).toBe("1.8em");
  });

  it("falls back to one ch per character", () => {
    expect(markerTextWidth("10.", unmeasured)).toBe("3ch");
  });
});

describe("createTextMeasurer", () => {
  it("measures nothing where there is no canvas", () => {
    const measure = createTextMeasurer({ family: "monospace", sizePx: 14 });
    expect(measure(" ")).toBeNull();
  });
});

interface LineSpec {
  line: number;
  class: string;
  style: string;
}

function decorate(lines: string[], measure: TextMeasurer = unmeasured): LineSpec[] {
  const state = EditorState.create({ doc: lines.join("\n") });
  const set = buildListLineDecorations(state, [{ from: 0, to: state.doc.length }], measure);
  const out: LineSpec[] = [];
  const iter = set.iter();
  while (iter.value) {
    out.push({
      line: state.doc.lineAt(iter.from).number,
      class: iter.value.spec.class,
      style: iter.value.spec.attributes.style,
    });
    iter.next();
  }
  return out;
}

describe("buildListLineDecorations", () => {
  it("decorates list lines only and marks the first line of each run", () => {
    const specs = decorate(["intro", "- one", "- two", "", "1. three"]);
    expect(specs).toEqual([
      { line: 2, class: "cm-list-line cm-list-bullet cm-list-first", style: "--list-text:1ch" },
      { line: 3, class: "cm-list-line cm-list-bullet", style: "--list-text:1ch" },
      { line: 5, class: "cm-list-line cm-list-ordered cm-list-first", style: "--list-text:1ch;--list-marker-text:2ch" },
    ]);
  });

  it("passes the indent of nested items as custom properties", () => {
    const specs = decorate(["- top", "    - nested", "        10. deep"]);
    expect(specs.map((s) => s.style)).toEqual([
      "--list-text:1ch",
      "--list-text:5ch",
      "--list-text:9ch;--list-marker-text:3ch",
    ]);
  });

  it("writes measured widths in em", () => {
    const specs = decorate(["- top", "    - nested", "12. ordered"], proportional);
    expect(specs.map((s) => s.style)).toEqual([
      "--list-text:0.25em",
      "--list-text:1.25em",
      "--list-text:0.25em;--list-marker-text:1.8em",
    ]);
  });

  it("skips lines inside fenced code blocks", () => {
    const specs = decorate(["```", "- not a list", "```", "- a list"]);
    expect(specs.map((s) => s.line)).toEqual([4]);
  });

  it("decorates only the given ranges", () => {
    const lines = ["- one", "- two", "- three"];
    const state = EditorState.create({ doc: lines.join("\n") });
    const second = state.doc.line(2);
    const set = buildListLineDecorations(state, [{ from: second.from, to: second.to }], unmeasured);
    expect(set.size).toBe(1);
  });
});

describe("listSpacing in an editor", () => {
  /**
   * Every character is `charPx.value` wide, so a test can swap the font under
   * the canvas. Like a real canvas, it keeps its font when given one it cannot parse.
   */
  function stubCanvas(charPx: { value: number }) {
    class FakeCanvas {
      getContext() {
        let font = "10px sans-serif";
        return {
          get font() { return font; },
          set font(value: string) { if (!value.includes("!")) font = value; },
          measureText: (text: string) => ({ width: text.length * charPx.value }),
        };
      }
    }
    vi.stubGlobal("OffscreenCanvas", FakeCanvas);
  }

  /** Stands in for `document.fonts`; the returned function finishes every pending load. */
  function stubFontLoading(): () => void {
    const pending: (() => void)[] = [];
    const fonts = { load: () => new Promise<void>((resolve) => { pending.push(resolve); }) };
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    return () => pending.forEach((resolve) => resolve());
  }

  function mount(doc: string, family = "Test Font"): EditorView {
    return new EditorView({
      doc,
      extensions: [listSpacing({ family, sizePx: 10 })],
      parent: document.body,
    });
  }

  const lineStyle = (view: EditorView, text: RegExp) =>
    within(view.dom).getByText(text).getAttribute("style");

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, "fonts");
    document.body.innerHTML = "";
  });

  it("writes the measured width of the prefix on the line", () => {
    stubCanvas({ value: 5 });
    const view = mount("    - nested item");
    // 4 spaces and the space after the bullet, half an em each
    expect(lineStyle(view, /nested item/)).toContain("--list-text: 2.5em");
    view.destroy();
  });

  it("falls back to ch for a font family the canvas rejects", () => {
    stubCanvas({ value: 5 });
    const view = mount("    - nested item", "!not a family");
    expect(lineStyle(view, /nested item/)).toContain("--list-text: 5ch");
    view.destroy();
  });

  it("keeps a task line at its checkbox width when the cursor moves onto it", () => {
    stubCanvas({ value: 5 });
    const view = mount("intro\n- [ ] task item");
    expect(lineStyle(view, /task item/)).toContain("--list-text: 0.5em");

    view.dispatch({ selection: { anchor: view.state.doc.line(2).to } });

    expect(lineStyle(view, /task item/)).toContain("--list-text: 0.5em");
    view.destroy();
  });

  it("measures again once the editor font has loaded", async () => {
    const charPx = { value: 5 };
    stubCanvas(charPx);
    const finishLoading = stubFontLoading();
    const view = mount("    - nested item");
    expect(lineStyle(view, /nested item/)).toContain("--list-text: 2.5em");

    charPx.value = 3;
    finishLoading();

    await vi.waitFor(() => expect(lineStyle(view, /nested item/)).toContain("--list-text: 1.5em"));
    view.destroy();
  });

  it("dispatches nothing when the loaded font measures the same", async () => {
    stubCanvas({ value: 5 });
    const finishLoading = stubFontLoading();
    const view = mount("- item");
    const dispatch = vi.spyOn(view, "dispatch");

    finishLoading();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(dispatch).not.toHaveBeenCalled();
    view.destroy();
  });

  it("leaves a destroyed editor alone when its font arrives late", async () => {
    const charPx = { value: 5 };
    stubCanvas(charPx);
    const finishLoading = stubFontLoading();
    const view = mount("- item");
    const dispatch = vi.spyOn(view, "dispatch");
    view.destroy();

    charPx.value = 3;
    finishLoading();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(dispatch).not.toHaveBeenCalled();
  });
});
