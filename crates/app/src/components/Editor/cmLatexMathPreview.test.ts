import { describe, it, expect, afterEach, vi } from "vitest";
import { within } from "@testing-library/react";
import { completionStatus, startCompletion } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { latexSupport } from "./cmLatex";
import {
  MAX_PREVIEW_EXPANDED, MAX_PREVIEW_MACRO_BODY, MAX_PREVIEW_SOURCE, expandedLength, katexMacros, mathAt,
  mathPreviewSource, previewMacros, renderMathPreview,
} from "./cmLatexMathPreview";
import { LATEX_TEST_OPTIONS } from "./latexFixtures";
import { MATH_ENVIRONMENTS, scanLatex } from "./latexScan";

/** The preview of the first formula in `text`. */
function previewOf(text: string) {
  const doc = scanLatex(text);
  if (doc.math.length === 0) return null;
  const math = doc.math[0];
  return mathPreviewSource(text.slice(math.range.from, math.range.to), math.environment);
}

const sourceOf = (text: string) => previewOf(text)?.source ?? null;

describe("mathPreviewSource", () => {
  it.each([
    ["a $x^2$ b", "x^2", false],
    ["a $$x^2$$ b", "x^2", true],
    ["a \\(x^2\\) b", "x^2", false],
    ["a \\[ x^2 \\] b", "x^2", true],
  ])("takes the formula of %s without its delimiters", (text, source, display) => {
    expect(previewOf(text)).toEqual({ source, display });
  });

  it("keeps an environment KaTeX knows", () => {
    expect(previewOf("\\begin{align}\na &= b\n\\end{align}")).toEqual({
      source: "\\begin{align}\na &= b\n\\end{align}", display: true,
    });
  });

  it("drops the blanks written inside the braces of the environment name", () => {
    expect(sourceOf("\\begin{ align }\na &= b\n\\end{ align }")).toBe("\\begin{align}\na &= b\n\\end{align}");
  });

  it("removes labels", () => {
    expect(sourceOf("\\begin{equation}\\label{eq:a} a = b \\label {eq:b}\\end{equation}")).toBe(
      "\\begin{equation} a = b \\end{equation}",
    );
  });

  it.each([
    ["\\begin{multline*}\na \\\\ b\n\\end{multline*}", "\\begin{gather*}\na \\\\ b\n\\end{gather*}", true],
    ["\\begin{flalign}\na &= b\n\\end{flalign}", "\\begin{align}\na &= b\n\\end{align}", true],
    ["\\begin{eqnarray*}\na &=& b\n\\end{eqnarray*}", "\\begin{array}{rcl}\na &=& b\n\\end{array}", true],
    ["\\begin{displaymath}\na = b\n\\end{displaymath}", "a = b", true],
    ["\\begin{math}\na = b\n\\end{math}", "a = b", false],
  ])("rewrites %s into something the preview can typeset", (text, source, display) => {
    expect(previewOf(text)).toEqual({ source, display });
  });

  it.each([
    "\\def\\d#1{#1#1}\\d{x}", "\\newcommand{\\d}[1]{#1#1}\\d{x}", "\\gdef\\d{x}", "\\let\\d\\frac",
    "\\global\\def\\d{x}", "\\edef\\d{x}", "\\xdef\\d{x}", "\\renewcommand{\\d}{x}", "\\providecommand{\\d}{x}",
    "\\futurelet\\d\\x y",
  ])(
    "is null for a formula that defines macros itself: %s",
    (formula) => {
      expect(previewOf(`$${formula}$`)).toBeNull();
    },
  );

  it("is not put off by a command that only starts like a definition", () => {
    expect(sourceOf("$\\define + \\letter$")).toBe("\\define + \\letter");
  });

  it("is null for an empty formula, an empty environment and one over the length limit", () => {
    expect(previewOf("a $$$$ b")).toBeNull();
    expect(previewOf("\\begin{align}\n\\end{align}")).toBeNull();
    expect(previewOf(`$${"x+".repeat(MAX_PREVIEW_SOURCE)}$`)).toBeNull();
  });
});

describe("mathAt", () => {
  const text = "a $x$ b \\[ y \\] c";
  const doc = scanLatex(text);

  it("is the formula that holds the position, delimiters included", () => {
    expect(mathAt(doc, text.indexOf("x"))?.display).toBe(false);
    expect(mathAt(doc, text.indexOf("$"))?.display).toBe(false);
    expect(mathAt(doc, text.indexOf("y"))?.display).toBe(true);
  });

  it("is null outside any formula", () => {
    expect(mathAt(doc, 0)).toBeNull();
    expect(mathAt(doc, text.indexOf(" b"))).toBeNull();
    expect(mathAt(doc, text.length)).toBeNull();
  });
});

describe("katexMacros", () => {
  it("passes the document's simple macros and leaves out the ones without a usable body", () => {
    const doc = scanLatex("\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\vec}[1]{\\mathbf{#1}}\n\\newcommand{\\opt}[2][x]{#1#2}\n\\def\\foo{y}");

    expect(katexMacros(doc)).toEqual({ "\\R": "\\mathbb{R}", "\\vec": "\\mathbf{#1}" });
  });

  it("leaves out a macro that does not use its last argument, which KaTeX would read with the wrong arity", () => {
    const doc = scanLatex("\\newcommand{\\ignore}[1]{}\n\\newcommand{\\first}[2]{#1}\n\\newcommand{\\both}[2]{#1#2}");

    expect(Object.keys(katexMacros(doc))).toEqual(["\\both"]);
  });

  it("leaves out a macro that uses an argument twice, and one that defines macros", () => {
    const doc = scanLatex("\\newcommand{\\twice}[1]{#1#1}\n\\newcommand{\\maker}{\\def\\x{y}}\n\\newcommand{\\abs}[1]{\\left|#1\\right|}\n\\newcommand{\\pair}[2]{(#2, #1)}");

    expect(Object.keys(katexMacros(doc))).toEqual(["\\abs", "\\pair"]);
  });

  it("leaves out a macro with a long body", () => {
    const doc = scanLatex(`\\newcommand{\\long}{${"x".repeat(MAX_PREVIEW_MACRO_BODY + 1)}}\n\\newcommand{\\short}{${"x".repeat(MAX_PREVIEW_MACRO_BODY)}}`);

    expect(Object.keys(katexMacros(doc))).toEqual(["\\short"]);
  });
});

describe("expandedLength", () => {
  it("is the length of a formula that uses no macro", () => {
    expect(expandedLength("x + \\alpha", { "\\R": "\\mathbb{R}" })).toBe(10);
  });

  it("adds the body of a macro at each use, and the bodies of the macros that one uses", () => {
    const macros = { "\\a": "xx\\b", "\\b": "yyy" };

    expect(expandedLength("\\b", macros)).toBe(2 + 3);
    expect(expandedLength("\\a\\a", macros)).toBe(4 + 2 * (4 + 3));
  });

  it("is infinite for a macro that reaches itself and for a chain that is too deep", () => {
    expect(expandedLength("\\a", { "\\a": "x\\b", "\\b": "y\\a" })).toBe(Infinity);
    const chain: Record<string, string> = {};
    const letters = "abcdefghijklmnop";
    for (let i = 0; i < letters.length - 1; i++) chain[`\\${letters[i]}`] = `\\${letters[i + 1]}`;
    chain["\\p"] = "x";

    expect(expandedLength("\\a", chain)).toBe(Infinity);
    expect(expandedLength("\\k", chain)).toBeLessThan(100);
  });

  it("is infinite past the budget, however the growth is spread", () => {
    const wide = { "\\a": "x".repeat(100) };
    const deep = { "\\a": "\\b".repeat(40), "\\b": "\\c".repeat(40), "\\c": "x".repeat(40) };

    expect(expandedLength("\\a".repeat(150), wide)).toBeLessThanOrEqual(MAX_PREVIEW_EXPANDED);
    expect(expandedLength("\\a".repeat(999), wide)).toBe(Infinity);
    expect(expandedLength("\\a", deep)).toBe(Infinity);
  });

  it("does not take an inherited property for a macro", () => {
    expect(expandedLength("\\constructor \\toString", {})).toBe("\\constructor \\toString".length);
  });
});

describe("previewMacros", () => {
  it("is the document's macros for an ordinary formula, and none for one that would expand too far", () => {
    const doc = scanLatex(`\\newcommand{\\a}{${"x".repeat(100)}}`);

    expect(previewMacros("\\a + \\a", doc)).toEqual(katexMacros(doc));
    expect(previewMacros("\\a".repeat(999), doc)).toEqual({});
  });
});

describe("renderMathPreview", () => {
  it("typesets a formula", () => {
    const html = renderMathPreview("x^2 + \\frac{1}{2}", false, {})!;

    expect(html).toContain("katex");
    expect(html).not.toContain("katex-error");
  });

  it("typesets a display environment", () => {
    expect(renderMathPreview("\\begin{align} a &= b \\\\ c &= d \\end{align}", true, {})).toContain("katex-display");
  });

  it.each([...MATH_ENVIRONMENTS])("typesets the math environment %s", (name) => {
    const columns = name.startsWith("alignat") ? "{2}" : "";
    const middle = name.startsWith("eqnarray") ? "&=&" : name.startsWith("align") || name.startsWith("flalign") ? "&=" : "=";
    const preview = previewOf(`\\begin{${name}}${columns}\na ${middle} b\n\\end{${name}}`)!;

    expect(renderMathPreview(preview.source, preview.display, {})).not.toContain("katex-error");
  });

  it("uses the document's macros, with their arguments", () => {
    const html = renderMathPreview("\\vec{v} \\in \\R", false, { "\\R": "\\mathbb{R}", "\\vec": "\\mathbf{#1}" })!;

    expect(html).not.toContain("katex-error");
    expect(html).toContain("mathbf");
  });

  it("shows an error for a formula it cannot typeset", () => {
    expect(renderMathPreview("\\frac{1}{", false, {})).toContain("katex-error");
  });

  it.each([
    "\\begin{cases }a\\end{cases}",
    "\\begin{p matrix}x\\end{p matrix}",
    "\\begin{\\foo}",
    `x${"^{".repeat(990)}`,
  ])("never throws, also when KaTeX fails outright: %s", (source) => {
    expect(() => renderMathPreview(source, false, {})).not.toThrow();
  });

  it.each([
    "\\text{<img src=x onerror=alert(1)>}",
    "\\href{javascript:alert(1)}{x}",
    "\\url{javascript:alert(1)}",
    "\\includegraphics{https://example.com/x.png}",
    "\\htmlId{x}{y}",
  ])("does not turn %s into a link, an image or an attribute", (source) => {
    const host = document.createElement("div");
    host.innerHTML = renderMathPreview(source, false, {}) ?? "";
    const elements = Array.from(host.getElementsByTagName("*"));

    expect(elements.map((e) => e.tagName.toLowerCase()).filter((tag) => ["a", "img", "script", "iframe"].includes(tag))).toEqual([]);
    expect(elements.flatMap((e) => e.getAttributeNames()).filter((name) => /^(href|src|id|on.*)$/.test(name))).toEqual([]);
  });

  it.each([
    ["many uses of a long macro", `\\newcommand{\\a}{${"x".repeat(MAX_PREVIEW_MACRO_BODY)}}`, "\\a".repeat(999)],
    ["a macro that doubles its argument, nested", "\\newcommand{\\d}[1]{#1#1}", `${"\\d{".repeat(8)}${"x".repeat(1900)}${"}".repeat(8)}`],
    ["a macro that copies its argument fifty times", `\\newcommand{\\a}[1]{${"#1".repeat(50)}}`, `\\a{\\a{${"x".repeat(100)}}}`],
    ["macros that call each other", "\\newcommand{\\a}{x\\b}\n\\newcommand{\\b}{y\\a}", "\\a"],
    ["a wide chain", `\\newcommand{\\a}{${"\\b".repeat(40)}}\n\\newcommand{\\b}{${"\\c".repeat(40)}}\n\\newcommand{\\c}{${"x".repeat(40)}}`, "\\a\\a\\a"],
  ])("typesets in bounded time whatever the document's macros are: %s", (_label, definitions, formula) => {
    const doc = scanLatex(definitions);
    const started = performance.now();

    const html = renderMathPreview(formula, false, previewMacros(formula, doc));

    expect(performance.now() - started).toBeLessThan(1500);
    expect(html).not.toBeNull();
  });

  it.each([
    ["thin spaces", `$${"a\\,b + ".repeat(101)}c$`],
    ["implications", `$${"a \\implies ".repeat(38)}b$`],
    ["thirty rows of integrals", `\\begin{align}\n${"I_n &= \\int_0^1 f(x)\\,dx \\; + \\; \\iint g\\,dx\\,dy \\implies a \\\\\n".repeat(30)}\\end{align}`],
  ])("typesets a long ordinary formula with many built-in macros: %s", (_label, text) => {
    const preview = previewOf(text)!;

    expect(renderMathPreview(preview.source, preview.display, {})).not.toContain("katex-error");
  });

  it("does not draw a box larger than the size limit", () => {
    const host = document.createElement("div");
    host.innerHTML = renderMathPreview("\\rule{9999em}{9999em}", false, {}) ?? "";
    const styles = Array.from(host.getElementsByTagName("*")).map((e) => e.getAttribute("style") ?? "");

    expect(styles.some((style) => style.includes("50em"))).toBe(true);
    expect(styles.filter((style) => style.includes("9999em"))).toEqual([]);
  });
});

describe("latexMathPreview in an editor", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
    vi.restoreAllMocks();
  });

  function mount(doc: string): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [latexSupport(LATEX_TEST_OPTIONS)] }),
      parent: document.body,
    });
    return view;
  }

  /** Rests the pointer on `pos` and waits past the hover time. jsdom has no
   * layout, so the view is told where the pointer is. */
  async function hoverAt(v: EditorView, pos: number): Promise<void> {
    Object.assign(v, {
      posAtCoords: () => pos,
      coordsAtPos: () => ({ top: 0, bottom: 20, left: 0, right: 10 }),
    });
    v.contentDOM.firstElementChild!.dispatchEvent(new MouseEvent("mousemove", { clientX: 5, clientY: 5, bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 750));
  }

  const preview = (v: EditorView) => within(v.dom).queryByRole("tooltip", { name: "Formula preview" });

  const TEXT = "\\documentclass{article}\n\\begin{document}\nText $x^2$ and $\\begin{cases }a\\end{cases}$ here \\sec\n\\end{document}";

  it("shows the formula under the pointer, typeset", async () => {
    const v = mount(TEXT);

    await hoverAt(v, TEXT.indexOf("x^2") + 1);

    expect(within(preview(v)!).getAllByText("x").length).toBeGreaterThan(0);
  });

  it("shows nothing over text that is not math", async () => {
    const v = mount(TEXT);

    await hoverAt(v, TEXT.indexOf("Text") + 1);

    expect(preview(v)).toBeNull();
  });

  it("closes when the document is edited", async () => {
    const v = mount(TEXT);
    await hoverAt(v, TEXT.indexOf("x^2") + 1);
    expect(preview(v)).not.toBeNull();

    v.dispatch({ changes: { from: TEXT.indexOf("x^2"), to: TEXT.indexOf("x^2") + 3, insert: "\\alpha" } });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(preview(v)).toBeNull();
  });

  it("leaves the editor's other tooltips working after a formula KaTeX fails on", async () => {
    const crashed = vi.spyOn(console, "error").mockImplementation(() => {});
    const v = mount(TEXT);

    await hoverAt(v, TEXT.indexOf("cases }") + 1);
    expect(preview(v)).toBeNull();

    await hoverAt(v, TEXT.indexOf("x^2") + 1);
    expect(preview(v)).not.toBeNull();
    v.dispatch({ selection: { anchor: TEXT.indexOf("\\sec") + 4 } });
    startCompletion(v);
    for (let i = 0; i < 40 && completionStatus(v.state) !== "active"; i++) await new Promise((r) => setTimeout(r, 25));
    expect(completionStatus(v.state)).toBe("active");
    expect(within(v.dom).getByRole("listbox")).toBeTruthy();
    expect(crashed).not.toHaveBeenCalled();
  });
});
