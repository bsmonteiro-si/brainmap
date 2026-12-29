import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { forceParsing } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

import { EM_DASH } from "../../utils/emDash";
import { scanEmDashes, scanWrittenEmDashes } from "./cmEmDash";
import { markdownDecorationExtensions, markdownLanguageExtensions } from "./cmMarkdownDisplay";

let view: EditorView | undefined;

function state(doc: string, anchor = 0) {
  return EditorState.create({
    doc,
    selection: { anchor },
    extensions: [
      ...markdownLanguageExtensions({ isDark: true, codeTheme: "" }),
      ...markdownDecorationExtensions({
        font: { family: "monospace", sizePx: 14 }, bulletStyle: "classic", arrowLigatures: true, arrowEnabledTypes: ["->"],
      }),
    ],
  });
}

function mount(doc: string, anchor = 0) {
  view = new EditorView({ parent: document.body, state: state(doc, anchor) });
}

const lines = () => [...view!.contentDOM.querySelectorAll(".cm-line")].map((l) => l.textContent);

afterEach(() => view?.destroy());

describe("em dashes in the editor", () => {
  it("shows the hyphens on the cursor's line and a dash on the others", () => {
    mount("a -- b\nc -- d");
    expect(lines()).toEqual(["a -- b", `c ${EM_DASH} d`]);

    view!.dispatch({ selection: { anchor: 8 } });

    expect(lines()).toEqual([`a ${EM_DASH} b`, "c -- d"]);
    expect(view!.state.doc.toString()).toBe("a -- b\nc -- d");
  });

  it("follows edits", () => {
    mount("\na - b");

    view!.dispatch({ changes: { from: 3, insert: "-" } });

    expect(lines()[1]).toBe(`a ${EM_DASH} b`);
  });

  it.each([
    ["inline code", "x `a -- b` y"],
    ["inline code with a backtick in it", "x ``a ` -- b`` y"],
    ["a fenced block", "```\na -- b\n```"],
    ["an indented block", "text\n\n    a -- b"],
    ["a heading underline", "Title\n--"],
    ["an HTML block", "<div>\na -- b\n</div>"],
    ["a math callout", "> [!math] T\n> a -- b"],
    ["a math callout in braces", "[!math] T {\na -- b\n}"],
    ["an open math callout", "[!math] T {\na -- b"],
    ["a link address", "[x](<a -- b.md>)"],
    ["a link definition", "[x -- y]: a.md"],
    ["an HTML attribute", "x <a title='a -- b'>y</a>"],
    ["an HTML comment", "x <!-- a -- b --> y"],
    ["a comment block", "<!--\na -- b\n-->"],
    ["a table rule", "| a | b |\n| -- | -- |\n| c | d |"],
  ])("leaves %s as it is", (_name, doc) => {
    expect(scanEmDashes(state("\n" + doc))).toEqual([]);
  });

  it("widens the dashes written in the text, on the cursor's line too", () => {
    mount(`a ${EM_DASH} b\nc ${EM_DASH} d -- e`);

    const wide = [...view!.contentDOM.querySelectorAll(".cm-em-dash")].map((e) => e.textContent);

    expect(wide).toEqual([EM_DASH, EM_DASH, EM_DASH]);
    expect(lines()).toEqual([`a ${EM_DASH} b`, `c ${EM_DASH} d ${EM_DASH} e`]);
  });

  it.each([
    ["code", `\`a ${EM_DASH} b\`\n\n\`\`\`\na ${EM_DASH} b\n\`\`\``],
    ["the source of a table", `| a ${EM_DASH} b |\n| --- |\n| c |`],
  ])("keeps the width of the dashes in %s", (_name, doc) => {
    expect(scanWrittenEmDashes(state(doc))).toEqual([]);
  });

  it("corrects itself when the rest of a long file is parsed", () => {
    // Only the start of a file is parsed when it opens.
    const doc = "text\n\n".repeat(3000) + "```\na -- b\n```\n";
    mount(doc);
    const dashes = () => scanEmDashes(view!.state).length;

    forceParsing(view!, view!.state.doc.length, 5000);

    expect(dashes()).toBe(0);
    view!.dispatch({ effects: EditorView.scrollIntoView(view!.state.doc.length) });
    let shown = 0;
    for (const source of view!.state.facet(EditorView.decorations)) {
      const set = typeof source === "function" ? source(view!) : source;
      set.between(0, view!.state.doc.length, (_from, _to, deco) => {
        if (deco.spec.widget?.constructor.name === "EmDashWidget") shown++;
      });
    }
    expect(shown).toBe(0);
  });

  it("shows a dash in the title of a callout", () => {
    mount("\n[!source] a -- b {\ntext\n}");

    expect(view!.contentDOM.textContent).toContain(`a ${EM_DASH} b`);
  });

  it("finds dashes in headings, lists, quotes and emphasis", () => {
    const doc = "# a -- b\n\n- c -- d\n\n> e -- f\n\n*g -- h*";

    expect(scanEmDashes(state(doc))).toHaveLength(4);
  });
});
