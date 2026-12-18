import { describe, it, expect, afterEach, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

import { BULLET_PRESETS, type BulletStyle } from "../../stores/uiStore";
import { markdownDecorationExtensions, markdownLanguageExtensions } from "./cmMarkdownDisplay";

const views: EditorView[] = [];

/** The decorations show raw syntax on the cursor's line; the doc starts with a
 *  blank line so the cursor (at 0) is never on a line under test. */
function mount(doc: string, opts: { bulletStyle?: BulletStyle; arrowLigatures?: boolean }): HTMLElement {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: "\n" + doc,
      extensions: [
        ...markdownLanguageExtensions({ isDark: true, codeTheme: "" }),
        ...markdownDecorationExtensions({
          font: { family: "monospace", sizePx: 14 },
          bulletStyle: opts.bulletStyle ?? "classic",
          arrowLigatures: opts.arrowLigatures ?? false,
          arrowEnabledTypes: ["->", "=>"],
        }),
      ],
    }),
  });
  views.push(view);
  return view.dom;
}

afterEach(() => {
  views.splice(0).forEach((v) => {
    v.dom.parentElement?.remove();
    v.destroy();
  });
});

describe("markdown display extensions", () => {
  it.each(Object.keys(BULLET_PRESETS) as BulletStyle[])("draws %s bullets", (style) => {
    const dom = mount("- one\n    - two\n", { bulletStyle: style });
    const text = dom.textContent ?? "";
    expect(text).toContain(BULLET_PRESETS[style][0]);
    expect(text).toContain(BULLET_PRESETS[style][1]);
  });

  it("draws arrow ligatures only when they are on", () => {
    expect(mount("a -> b\n", { arrowLigatures: true }).textContent).toContain("→");
    expect(mount("a -> b\n", { arrowLigatures: false }).textContent).not.toContain("→");
  });
});
