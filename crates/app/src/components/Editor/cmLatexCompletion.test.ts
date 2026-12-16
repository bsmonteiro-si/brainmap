import { describe, it, expect, afterEach } from "vitest";
import { CompletionContext, completionStatus, startCompletion, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { latexSupport } from "./cmLatex";
import { latexCompletionSource, relativeTexPath } from "./cmLatexCompletion";
import { latexDocField } from "./cmLatexState";
import { LATEX_TEST_OPTIONS } from "./latexFixtures";

const FILES = ["book/main.tex", "book/sections/one.tex", "book/two.tex", "other/three.tex", "book/notes.txt", "top.tex"];

/** Completion at the `|` of `marked`, as the popup would get it. */
function complete(marked: string, explicit = false): CompletionResult | null {
  const pos = marked.indexOf("|");
  const state = EditorState.create({ doc: marked.replace("|", ""), extensions: [latexDocField] });
  const source = latexCompletionSource({ path: "book/main.tex", workspaceFiles: () => FILES });
  return source(new CompletionContext(state, pos, explicit)) as CompletionResult | null;
}

function labels(result: CompletionResult | null): string[] {
  return result ? result.options.map((o) => o.label) : [];
}

/** The text the result would replace, around the cursor. */
function replaced(marked: string, result: CompletionResult): string {
  return marked.replace("|", "").slice(result.from, result.to ?? marked.indexOf("|"));
}

/** The document after the option labeled `label` is accepted at the `|` of `marked`. */
function accept(marked: string, label: string): string {
  const pos = marked.indexOf("|");
  const view = new EditorView({
    state: EditorState.create({ doc: marked.replace("|", ""), selection: { anchor: pos }, extensions: [latexDocField] }),
  });
  const source = latexCompletionSource({ path: "book/main.tex", workspaceFiles: () => FILES });
  const result = source(new CompletionContext(view.state, pos, true)) as CompletionResult;
  const option = result.options.find((o) => o.label === label)!;
  if (typeof option.apply === "function") option.apply(view, option, result.from, result.to ?? pos);
  else view.dispatch({ changes: { from: result.from, to: result.to ?? pos, insert: option.apply ?? option.label } });
  const text = view.state.doc.toString();
  view.destroy();
  return text;
}

describe("latexCompletionSource, commands", () => {
  it("offers commands after a backslash and letters, replacing what was typed", () => {
    const marked = "text \\sec|";
    const result = complete(marked)!;

    expect(labels(result)).toEqual(expect.arrayContaining(["\\section", "\\subsection", "\\textbf", "\\frac"]));
    expect(replaced(marked, result)).toBe("\\sec");
  });

  it("offers the commands the document defines, once each and not twice with the built-in ones", () => {
    const result = complete("\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\R}{x}\n\\def\\foo{y}\n\\renewcommand{\\vec}[1]{z}\n\\|", true);

    expect(labels(result).filter((l) => l === "\\R")).toEqual(["\\R"]);
    expect(labels(result)).toContain("\\foo");
    expect(labels(result).filter((l) => l === "\\vec")).toEqual(["\\vec"]);
  });

  it("inserts a command that takes arguments with its braces", () => {
    expect(accept("a \\textb| c", "\\textbf")).toBe("a \\textbf{} c");
    expect(accept("\\fra|", "\\frac")).toBe("\\frac{}{}");
    expect(accept("\\alp|", "\\alpha")).toBe("\\alpha");
  });

  it("replaces the whole word the cursor is in, and adds no braces when the command has them", () => {
    expect(accept("\\sec|tion{Intro}", "\\subsection")).toBe("\\subsection{Intro}");
    expect(accept("\\tex|tbf more", "\\textit")).toBe("\\textit{} more");
  });

  it("gives a command the document defines its braces, by its argument count", () => {
    const marked = "\\newcommand{\\pair}[2]{(#1, #2)}\n\\newcommand{\\R}{\\mathbb{R}}\n\\pa|";

    expect(accept(marked, "\\pair").split("\n")[2]).toBe("\\pair{}{}");
    expect(accept(marked.replace("\\pa|", "\\|"), "\\R").split("\n")[2]).toBe("\\R");
  });

  it("offers nothing once a command is typed in full and begins no other", () => {
    expect(complete("\\alpha|")).toBeNull();
    expect(complete("\\maketitle|", true)).toBeNull();
    expect(complete("\\item|")).toBeNull();
    // \in is a command and also the beginning of \int, \input and others.
    expect(labels(complete("\\in|"))).toEqual(expect.arrayContaining(["\\in", "\\int", "\\input"]));
  });

  it("offers nothing after a lone backslash unless asked", () => {
    expect(complete("a \\|")).toBeNull();
    expect(labels(complete("a \\|", true))).toContain("\\section");
  });

  it("offers nothing after a line break command", () => {
    expect(complete("a \\\\|", true)).toBeNull();
    expect(complete("a \\\\b|")).toBeNull();
  });

  it("offers nothing in plain text", () => {
    expect(complete("plain text|", true)).toBeNull();
  });

  /** Whether the popup that opened at the `|` stays open once `text` stands in its range. */
  function staysOpenFor(marked: string, text: string): boolean {
    const pos = marked.indexOf("|");
    const state = EditorState.create({ doc: marked.replace("|", ""), extensions: [latexDocField] });
    const result = complete(marked)!;
    return (result.validFor as (text: string, from: number, to: number, state: EditorState) => boolean)(text, result.from, pos, state);
  }

  it("keeps the popup open while a command name is typed and closes it after the name", () => {
    expect(staysOpenFor("\\se|", "\\sect")).toBe(true);
    expect(staysOpenFor("\\se|", "\\sect{")).toBe(false);
  });

  it("closes the popup when the typed command is complete and inserts nothing more", () => {
    expect(staysOpenFor("\\al|", "\\alpha")).toBe(false);
    // \frac completes to itself plus braces, and \in begins other commands.
    expect(staysOpenFor("\\fr|", "\\frac")).toBe(true);
    expect(staysOpenFor("\\i|", "\\in")).toBe(true);
  });

  it("offers a command with braces even when its name is typed in full", () => {
    expect(labels(complete("\\frac|"))).toContain("\\frac");
    expect(accept("\\frac|", "\\frac")).toBe("\\frac{}{}");
  });

  it("matches on what was typed when other letters follow the cursor", () => {
    const marked = "The \\textb|important";
    const result = complete(marked)!;

    expect(replaced(marked, result)).toBe("\\textb");
    expect(accept(marked, "\\textbf")).toBe("The \\textbf{}important");
  });

  it("gives a command with an optional first argument braces for the mandatory ones only", () => {
    expect(accept("\\newcommand{\\opt}[2][x]{#1#2}\n\\op|", "\\opt").split("\n")[1]).toBe("\\opt{}");
  });
});

describe("latexCompletionSource, arguments", () => {
  it("offers environments inside \\begin, the built-in ones and the document's own", () => {
    const marked = "\\begin{mybox}\\end{mybox}\n\\begin{ite|";
    const result = complete(marked)!;

    expect(labels(result)).toEqual(expect.arrayContaining(["itemize", "align", "mybox"]));
    expect(replaced(marked, result)).toBe("ite");
  });

  it("puts the environment that is open at the cursor first inside \\end", () => {
    const result = complete("\\begin{a}\\end{a}\n\\begin{frame}\n\\begin{mybox}\n\\end{|")!;

    expect(result.options[0].label).toBe("mybox");
    expect(labels(result).filter((l) => l === "mybox")).toHaveLength(1);
    // The popup orders by match and boost, not by position in the list.
    const boosts = result.options.map((o) => o.boost ?? 0);
    expect(boosts[0]).toBeGreaterThan(Math.max(...boosts.slice(1)));
  });

  it.each(["\\ref{|", "\\eqref{|", "\\cref{sec:a, |", "\\autoref*{|", "\\pageref{se|"])(
    "offers the document's labels in %s",
    (tail) => {
      const result = complete(`\\label{sec:a}\\label{eq:b}\\label{sec:a}\n${tail}`)!;

      expect(labels(result)).toEqual(["sec:a", "eq:b"]);
    },
  );

  it("replaces only the name being typed in a comma list", () => {
    const marked = "\\label{sec:a}\n\\cref{eq:b, se|";
    const result = complete(marked)!;

    expect(replaced(marked, result)).toBe("se");
  });

  it("replaces the whole name the cursor is in", () => {
    expect(accept("\\label{sec:a}\\label{sec:b}\n\\ref{sec|:a, x}", "sec:b").split("\n")[1]).toBe("\\ref{sec:b, x}");
  });

  it("offers nothing once a name is typed in full and begins no other", () => {
    expect(complete("\\label{sec:a}\\label{eq:b}\n\\ref{sec:a|}")).toBeNull();
    expect(labels(complete("\\label{sec:a}\\label{sec:ab}\n\\ref{sec:a|}"))).toEqual(["sec:a", "sec:ab"]);
  });

  it("answers quickly on a long line of unclosed optional arguments", () => {
    const marked = `${"\\cite[".repeat(20_000)}|`;
    const started = performance.now();

    complete(marked, true);

    expect(performance.now() - started).toBeLessThan(500);
  });

  it("offers the document's bibliography keys inside a citation", () => {
    const result = complete("\\bibitem{meek1962}\\bibitem{smith1776}\n\\citep[p.~3]{|")!;

    expect(labels(result)).toEqual(["meek1962", "smith1776"]);
  });

  it.each(["\\input{|", "\\include{sec|", "\\subfile{|"])("offers the workspace's .tex files in %s", (tail) => {
    const result = complete(tail)!;

    expect(labels(result)).toEqual(["sections/one", "two", "../other/three", "../top"]);
  });

  it("offers nothing inside the braces of other commands", () => {
    expect(complete("\\textbf{bo|")).toBeNull();
    expect(complete("\\section{Int|", true)).toBeNull();
  });
});

describe("latexCompletionSource, where nothing is offered", () => {
  it.each([
    ["a comment", "% \\sec|"],
    ["the end of a comment", "text % note \\ref{|"],
    ["a verbatim environment", "\\begin{verbatim}\n\\sec|\n\\end{verbatim}"],
    ["the argument of \\url", "\\url{http://a.b/\\sec|}"],
    ["after \\end{document}", "\\begin{document}\\end{document}\n\\sec|"],
  ])("in %s", (_label, marked) => {
    expect(complete(marked, true)).toBeNull();
  });
});

describe("relativeTexPath", () => {
  it.each([
    ["book/main.tex", "book/two.tex", "two"],
    ["book/main.tex", "book/sections/one.tex", "sections/one"],
    ["book/sections/one.tex", "book/main.tex", "../main"],
    ["book/main.tex", "other/three.tex", "../other/three"],
    ["main.tex", "sections/one.TEX", "sections/one"],
    ["a/b/c.tex", "a/x/y.tex", "../x/y"],
  ])("from %s to %s is %s", (from, to, expected) => {
    expect(relativeTexPath(from, to)).toBe(expected);
  });
});

describe("the completion popup in a LaTeX editor", () => {
  let view: EditorView | null = null;

  afterEach(() => {
    view?.destroy();
    view = null;
  });

  it("is available in a document and absent from a read-only one and from a package", () => {
    const withCompletion = (options = LATEX_TEST_OPTIONS) => {
      view?.destroy();
      view = new EditorView({
        state: EditorState.create({ doc: "\\sec", selection: { anchor: 4 }, extensions: [latexSupport(options)] }),
        parent: document.body,
      });
      startCompletion(view);
      return completionStatus(view.state);
    };

    expect(withCompletion()).toBe("pending");
    expect(withCompletion({ ...LATEX_TEST_OPTIONS, readOnly: true })).toBeNull();
    expect(withCompletion({ ...LATEX_TEST_OPTIONS, document: false })).toBeNull();
  });
});
