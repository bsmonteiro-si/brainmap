import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import { closeBrackets, closeBracketsKeymap, completionStatus, selectedCompletion, snippet } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab, undo } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { latexSupport } from "./cmLatex";
import { latexEnterAfterBegin, latexInput } from "./cmLatexTyping";
import { LATEX_COMMANDS } from "./latexCommands";
import { LATEX_TEST_OPTIONS } from "./latexFixtures";

// jsdom has no layout: the completion popup asks a Range for its rectangles
// when it positions itself.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
});

// `|` marks the cursor in the documents below; `[` and `]` mark a selection
// where a test needs one.

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
});

/** What `MarkdownEditor` installs around the LaTeX support for a raw file. */
const EDITOR: Extension = [
  history(),
  keymap.of([...closeBracketsKeymap, indentWithTab, ...historyKeymap, ...defaultKeymap]),
  EditorState.languageData.of(() => [{ closeBrackets: { brackets: ["(", "[", "{", "`"] } }]),
  closeBrackets(),
];

/** An editor set up the way `MarkdownEditor` sets up a `.tex` file: LaTeX
 * support, then the editor's own key map and bracket closing. `editorFirst`
 * puts the editor's part first, to show the result does not depend on the order. */
function mount(marked: string, options = LATEX_TEST_OPTIONS, setup: { indent?: string; editorFirst?: boolean } = {}): EditorView {
  const cursor = marked.indexOf("|");
  const doc = marked.replace("|", "");
  const latex = latexSupport(options);
  view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor < 0 ? doc.length : cursor },
      extensions: [indentUnit.of(setup.indent ?? "  "), setup.editorFirst ? [EDITOR, latex] : [latex, EDITOR]],
    }),
    parent: document.body,
  });
  return view;
}

/** Waits until the completion popup is open and takes key presses. */
async function popupOpen(v: EditorView): Promise<void> {
  for (let i = 0; i < 40 && completionStatus(v.state) !== "active"; i++) await new Promise((r) => setTimeout(r, 25));
  expect(completionStatus(v.state)).toBe("active");
  // The popup ignores keys for a moment after it opens.
  await new Promise((r) => setTimeout(r, 100));
}

/** Types `text` one character at a time, through the input handlers the editor has. */
function type(v: EditorView, text: string): void {
  for (const ch of text) {
    const { from, to } = v.state.selection.main;
    const insert = () => v.state.update(v.state.replaceSelection(ch), { userEvent: "input.type" });
    const handled = v.state.facet(EditorView.inputHandler).some((handler) => handler(v, from, to, ch, insert));
    if (!handled) v.dispatch(insert());
  }
}

function press(v: EditorView, key: string): boolean {
  return runScopeHandlers(v, new KeyboardEvent("keydown", { key }), "editor");
}

/** The document with `|` at the cursor. */
function shown(v: EditorView): string {
  const text = v.state.doc.toString();
  const head = v.state.selection.main.head;
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

describe("typing brackets in a LaTeX document", () => {
  it("closes a brace and leaves an escaped one alone", () => {
    const v = mount("|");

    type(v, "\\textbf{");
    expect(shown(v)).toBe("\\textbf{|}");

    type(v, "x} \\{");
    expect(shown(v)).toBe("\\textbf{x} \\{|");
  });

  it("leaves an escaped bracket and parenthesis alone", () => {
    const v = mount("|");

    type(v, "\\[ \\(");

    expect(shown(v)).toBe("\\[ \\(|");
  });

  it("closes a brace after an escaped backslash", () => {
    const v = mount("|");

    type(v, "\\\\{");

    expect(shown(v)).toBe("\\\\{|}");
  });

  it("does not pair a backtick, which opens a quote", () => {
    const v = mount("|");

    type(v, "`palavra'");

    expect(shown(v)).toBe("`palavra'|");
  });
});

describe("typing a dollar sign in a LaTeX document", () => {
  it.each([
    ["$x$", "$x$|"],
    ["$$x$$", "$$x$$|"],
    ["R\\$ 50", "R\\$ 50|"],
    ["a $b$ and $c$", "a $b$ and $c$|"],
  ])("gives %s when it is typed character by character", (typed, expected) => {
    const v = mount("|");

    type(v, typed);

    expect(shown(v)).toBe(expected);
  });

  it("opens a pair with the cursor inside", () => {
    const v = mount("a |");

    type(v, "$");

    expect(shown(v)).toBe("a $|$");
  });

  it("closes math opened by hand with a single sign", () => {
    const v = mount("a $x| b");

    type(v, "$");

    expect(shown(v)).toBe("a $x$| b");
  });

  it("inserts a single sign in front of a word", () => {
    const v = mount("a |word");

    type(v, "$");

    expect(shown(v)).toBe("a $|word");
  });

  it("wraps a selection", () => {
    const v = mount("a x+y b");
    v.dispatch({ selection: EditorSelection.range(2, 5) });

    type(v, "$");

    expect(v.state.doc.toString()).toBe("a $x+y$ b");
    expect(v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)).toBe("x+y");
  });

  it("inserts a plain sign inside a comment and inside verbatim", () => {
    const comment = mount("% cost |");
    type(comment, "$");
    expect(shown(comment)).toBe("% cost $|");
    comment.destroy();

    const verbatim = mount("\\begin{verbatim}\n|\n\\end{verbatim}");
    type(verbatim, "$");
    expect(shown(verbatim)).toBe("\\begin{verbatim}\n$|\n\\end{verbatim}");
  });

  it("leaves other characters to the editor", () => {
    const state = mount("|").state;

    expect(latexInput(state, 0, 0, "a")).toBeNull();
    expect(latexInput(state, 0, 0, "$$")).toBeNull();
  });
});

describe("typing through braces a completion left", () => {
  it("steps over a closing brace when every brace has its partner", () => {
    const v = mount("\\textbf{bold|} and more");

    type(v, "}");

    expect(shown(v)).toBe("\\textbf{bold}| and more");
  });

  it("inserts the brace when one is still open somewhere", () => {
    const v = mount("\\emph{open \\textbf{bold|}");

    type(v, "}");

    expect(shown(v)).toBe("\\emph{open \\textbf{bold}|}");
  });

  it("inserts an escaped brace in front of a brace, in a document whose braces are balanced", () => {
    const v = mount("\\textbf{a \\|}");

    type(v, "}");

    expect(shown(v)).toBe("\\textbf{a \\}|}");
    expect(v.state.doc.toString().match(/[^\\]\}/g)).toHaveLength(1);
  });

  it.each([
    ["a comment", "% code {a|}\ntext"],
    ["verbatim", "\\begin{verbatim}\nint f() {|}\n\\end{verbatim}"],
    ["a listing", "\\begin{lstlisting}\nmap[k] = {|}\n\\end{lstlisting}"],
  ])("inserts the brace in %s, where the scan sees no braces at all", (_label, marked) => {
    const v = mount(marked);

    type(v, "}");

    expect(shown(v)).toBe(marked.replace("|}", "}|}"));
  });
});

describe("a dollar sign and the paragraph around it", () => {
  it("closes inline math that wrapped onto a second line with a single sign", () => {
    const v = mount("see $a +\nb|");

    type(v, "$");

    expect(shown(v)).toBe("see $a +\nb$|");
  });

  it("opens a pair after math closed on an earlier line of the paragraph", () => {
    const v = mount("see $a +\nb$ and |");

    type(v, "$");

    expect(shown(v)).toBe("see $a +\nb$ and $|$");
  });

  it("does not count math left open in an earlier paragraph", () => {
    const v = mount("broken $a\n\nnew |");

    type(v, "$");

    expect(shown(v)).toBe("broken $a\n\nnew $|$");
  });

  it("does not count an escaped sign or one in a comment", () => {
    const v = mount("R\\$ 5 % or $ 6\nthen |");

    type(v, "$");

    expect(shown(v)).toBe("R\\$ 5 % or $ 6\nthen $|$");
  });
});

describe("Backspace in an empty pair of dollar signs", () => {
  it("removes both signs", () => {
    const v = mount("a |");
    type(v, "$");

    expect(press(v, "Backspace")).toBe(true);

    expect(shown(v)).toBe("a |");
  });

  it("removes one sign when the two are a closer and an opener", () => {
    const v = mount("$x$|$y$");

    press(v, "Backspace");

    expect(shown(v)).toBe("$x|$y$");
  });

  it("removes one sign after an escaped one", () => {
    const v = mount("\\$|$");

    press(v, "Backspace");

    expect(shown(v)).toBe("\\|$");
  });

  it("removes one sign in a comment and the selection when there is one", () => {
    const comment = mount("% cost $|$");
    press(comment, "Backspace");
    expect(shown(comment)).toBe("% cost |$");
    comment.destroy();

    // The head of the selection sits between the two signs: only the selection goes.
    const selected = mount("x$$y");
    selected.dispatch({ selection: EditorSelection.range(0, 2) });
    press(selected, "Backspace");
    expect(selected.state.doc.toString()).toBe("$y");
  });
});

describe("Enter after \\begin", () => {
  it("adds the matching \\end and puts the cursor on an indented line between", () => {
    const v = mount("\\begin{itemize}|");

    expect(press(v, "Enter")).toBe(true);

    expect(shown(v)).toBe("\\begin{itemize}\n  |\n\\end{itemize}");
  });

  it("indents by the editor's indent unit, from the indentation of the \\begin line", () => {
    const v = mount("  \\begin{center}|", LATEX_TEST_OPTIONS, { indent: "    " });

    press(v, "Enter");

    expect(shown(v)).toBe("  \\begin{center}\n      |\n  \\end{center}");
  });

  it.each([
    "\\begin{tabular}[t]{ll}",
    "\\begin{tabular}{@{}ll@{}}",
    "\\begin{tabular}{p{3cm}l}  ",
  ])("works after the arguments of %s", (begin) => {
    const v = mount(`${begin}|`);

    press(v, "Enter");

    expect(v.state.doc.toString()).toBe(`${begin}\n  \n\\end{tabular}`);
  });

  it("closes an environment nested in one of the same name", () => {
    const v = mount("\\begin{itemize}\n  \\item a\n  \\begin{itemize}|\n\\end{itemize}");

    press(v, "Enter");

    expect(shown(v)).toBe("\\begin{itemize}\n  \\item a\n  \\begin{itemize}\n    |\n  \\end{itemize}\n\\end{itemize}");
  });

  it.each([
    ["verbatim", "\\begin{verbatim}"],
    ["lstlisting with options", "\\begin{lstlisting}[language=C]"],
    ["minted", "\\begin{minted}{python}"],
  ])("closes %s without indenting its content, also above existing text", (_label, begin) => {
    const name = /\{(\w+)\}/.exec(begin)![1];
    const v = mount(`${begin}|\nexisting text`);

    press(v, "Enter");

    expect(shown(v)).toBe(`${begin}\n|\n\\end{${name}}\nexisting text`);
  });

  it("adds nothing when the environment is already closed", () => {
    const v = mount("\\begin{itemize}|\n\\end{itemize}");

    press(v, "Enter");

    expect(v.state.doc.toString()).toBe("\\begin{itemize}\n\n\\end{itemize}");
  });

  it("closes \\begin{document} only when nothing follows it", () => {
    const empty = mount("\\documentclass{article}\n\\begin{document}|\n\n");
    press(empty, "Enter");
    expect(empty.state.doc.toString()).toContain("\\end{document}");
    empty.destroy();

    const withBody = mount("\\documentclass{article}\n\\begin{document}|\nBody text.\n");
    press(withBody, "Enter");
    expect(withBody.state.doc.toString()).toBe("\\documentclass{article}\n\\begin{document}\n\nBody text.\n");
  });

  it.each([
    ["text follows the cursor", "\\begin{itemize}| \\item a"],
    ["the cursor is not after the \\begin", "\\begin{itemize} text|"],
    ["the line is a comment", "% \\begin{itemize}|"],
    ["the \\begin is inside verbatim", "\\begin{verbatim}\n\\begin{itemize}|\n\\end{verbatim}"],
  ])("adds nothing when %s", (_label, marked) => {
    const v = mount(marked);

    press(v, "Enter");

    expect(v.state.doc.toString()).not.toContain("\\end{itemize}");
  });

  it("adds nothing with a range selection or more than one cursor", () => {
    const v = mount("\\begin{itemize}");
    const range = v.state.update({ selection: EditorSelection.range(0, v.state.doc.length) }).state;
    const two = EditorState.create({
      doc: "\\begin{a}\n\\begin{b}",
      selection: EditorSelection.create([EditorSelection.cursor(9), EditorSelection.cursor(19)]),
      extensions: [EditorState.allowMultipleSelections.of(true), latexSupport(LATEX_TEST_OPTIONS)],
    });

    expect(latexEnterAfterBegin(v.state)).not.toBeNull();
    expect(latexEnterAfterBegin(range)).toBeNull();
    expect(latexEnterAfterBegin(two)).toBeNull();
  });

  it("is undone in one step", () => {
    const v = mount("\\begin{itemize}|");
    press(v, "Enter");

    undo(v);

    expect(v.state.doc.toString()).toBe("\\begin{itemize}");
  });
});

describe("Enter in a list", () => {
  const list = (body: string) => `\\begin{itemize}\n${body}\n\\end{itemize}`;

  it("starts the next item at the same indentation", () => {
    const v = mount(list("  \\item first|"));

    press(v, "Enter");

    expect(shown(v)).toBe(list("  \\item first\n  \\item |"));
  });

  it("continues after an item with a label", () => {
    const v = mount("\\begin{description}\n  \\item[Term] meaning|\n\\end{description}");

    press(v, "Enter");

    expect(shown(v)).toBe("\\begin{description}\n  \\item[Term] meaning\n  \\item |\n\\end{description}");
  });

  it("continues in a list that is not closed yet", () => {
    const v = mount("\\begin{enumerate}\n\\item first|");

    press(v, "Enter");

    expect(shown(v)).toBe("\\begin{enumerate}\n\\item first\n\\item |");
  });

  it.each(["itemize*", "enumerate*"])("continues in the starred list %s", (name) => {
    const v = mount(`\\begin{${name}}\n\\item a|\n\\end{${name}}`);

    press(v, "Enter");

    expect(v.state.doc.toString()).toBe(`\\begin{${name}}\n\\item a\n\\item \n\\end{${name}}`);
  });

  it("goes by the innermost environment around the cursor", () => {
    const inListInFigure = mount("\\begin{figure}\n\\begin{itemize}\n\\item a|\n\\end{itemize}\n\\end{figure}");
    press(inListInFigure, "Enter");
    expect(inListInFigure.state.doc.toString().match(/\\item/g)).toHaveLength(2);
    inListInFigure.destroy();

    const inCenterInList = mount("\\begin{itemize}\n\\begin{center}\n\\item a|\n\\end{center}\n\\end{itemize}");
    press(inCenterInList, "Enter");
    expect(inCenterInList.state.doc.toString().match(/\\item/g)).toHaveLength(1);
    inCenterInList.destroy();

    const afterClosedList = mount("\\begin{center}\n\\begin{itemize}\n\\item a\n\\end{itemize}\n\\item b|\n\\end{center}");
    press(afterClosedList, "Enter");
    expect(afterClosedList.state.doc.toString().match(/\\item/g)).toHaveLength(2);
    afterClosedList.destroy();

    const inOpenListInClosed = mount("\\begin{center}\n\\begin{enumerate}\n\\item a|\n\\end{center}");
    press(inOpenListInClosed, "Enter");
    expect(inOpenListInClosed.state.doc.toString().match(/\\item/g)).toHaveLength(2);
    inOpenListInClosed.destroy();

    const afterOpenNonList = mount("\\begin{itemize}\n\\item a\n\\begin{center}\n\\item b|\n\\end{itemize}");
    press(afterOpenNonList, "Enter");
    expect(afterOpenNonList.state.doc.toString().match(/\\item/g)).toHaveLength(2);
    view = null;
  });

  it("keeps an \\item with no trailing blank that sits right below another item", () => {
    const v = mount(list("  \\item first\n  \\item|"));

    press(v, "Enter");

    expect(v.state.doc.toString()).toBe(list("  \\item first\n  \\item\n  "));
  });

  it("removes the empty item a continuation left, which ends the list, and undo brings it back", () => {
    const v = mount(list("  \\item first|"));
    press(v, "Enter");

    press(v, "Enter");
    expect(shown(v)).toBe(list("  \\item first\n|"));

    undo(v);
    expect(v.state.doc.toString()).toBe(list("  \\item first\n  \\item "));
  });

  it.each([
    ["an \\item typed by hand, with nothing after it", "  \\item|"],
    ["an \\item that has only a label", "  \\item[Term]|"],
    ["a first \\item followed by a blank", "  \\item |"],
    ["a command that only starts with \\item", "  \\itemsep 2pt|"],
  ])("keeps %s and breaks the line", (_label, line) => {
    const v = mount(list(line));

    press(v, "Enter");

    expect(v.state.doc.toString()).toBe(list(`${line.replace("|", "")}\n  `));
  });

  it("breaks the line in the middle of an item as usual", () => {
    const v = mount(list("  \\item fir|st"));

    press(v, "Enter");

    expect(v.state.doc.toString()).toBe(list("  \\item fir\n  st"));
  });

  it.each([
    ["outside a list", "\\item loose|"],
    ["in an environment that is not a list", "\\begin{center}\n\\item odd|\n\\end{center}"],
    ["in a definition", "\\newcommand{\\x}{\\item a|}"],
    ["in a comment", "\\begin{itemize}\n% \\item note|\n\\end{itemize}"],
  ])("adds no \\item %s", (_label, marked) => {
    const v = mount(marked);

    press(v, "Enter");

    expect(v.state.doc.toString().match(/\\item/g)).toHaveLength(1);
  });
});

describe("Enter and typing elsewhere", () => {
  it("is a plain newline on a plain line", () => {
    const v = mount("plain|");

    press(v, "Enter");

    expect(shown(v)).toBe("plain\n|");
  });

  it("does nothing special in a read-only document or in a package file", () => {
    for (const options of [{ ...LATEX_TEST_OPTIONS, readOnly: true }, { ...LATEX_TEST_OPTIONS, document: false }]) {
      const v = mount("\\begin{itemize}|", options);
      press(v, "Enter");
      expect(v.state.doc.toString()).toBe("\\begin{itemize}\n");
      type(v, "$");
      expect(v.state.doc.toString()).toBe("\\begin{itemize}\n$");
      v.destroy();
    }
    view = null;
  });

  it("behaves the same when the editor's own extensions come before the LaTeX support", () => {
    const v = mount("|", LATEX_TEST_OPTIONS, { editorFirst: true });

    type(v, "\\{ \\textbf{x} $");
    expect(shown(v)).toBe("\\{ \\textbf{x} $|$");

    press(v, "Backspace");
    expect(shown(v)).toBe("\\{ \\textbf{x} |");

    press(v, "Enter");
    type(v, "\\begin{center}");
    press(v, "Enter");
    expect(v.state.doc.toString()).toBe("\\{ \\textbf{x} \n\\begin{center}\n  \n\\end{center}");
  });

  it("reads at most 200 lines back for an open dollar sign", () => {
    const v = mount(`$ open\n${"line\n".repeat(250)}here |`);

    type(v, "$");

    expect(shown(v).endsWith("here $|$")).toBe(true);
  });
});

describe("keys while the completion popup is open", () => {
  it("opens while a command is typed, with no option selected", async () => {
    const v = mount("|");

    type(v, "\\se");
    await popupOpen(v);

    expect(selectedCompletion(v.state)).toBeNull();
  });

  it("keeps Enter a newline after a fully typed command", async () => {
    const v = mount("\\begin{itemize}\n|\n\\end{itemize}");
    type(v, "\\ite");
    await popupOpen(v);
    type(v, "m");

    press(v, "Enter");

    expect(shown(v)).toBe("\\begin{itemize}\n\\item\n|\n\\end{itemize}");
  });

  it("takes the first option with Tab, then leaves the braces with Tab", async () => {
    const v = mount("|");
    type(v, "\\textb");
    await popupOpen(v);

    press(v, "Tab");
    expect(shown(v)).toBe("\\textbf{|}");

    type(v, "bold");
    press(v, "Tab");
    expect(shown(v)).toBe("\\textbf{bold}|");
  });

  it("takes a completion with Tab inside the braces of an unfinished snippet", async () => {
    const v = mount("|");
    type(v, "\\fra");
    await popupOpen(v);
    press(v, "Tab");
    expect(shown(v)).toBe("\\frac{|}{}");

    type(v, "\\alp");
    await popupOpen(v);
    press(v, "Tab");

    expect(shown(v)).toBe("\\frac{\\alpha|}{}");
  });

  it("opens for a command typed right in front of other letters, and Tab takes it", async () => {
    const v = mount("The |important");
    type(v, "\\textb");
    await popupOpen(v);

    press(v, "Tab");

    expect(shown(v)).toBe("The \\textbf{|}important");
  });

  it("closes once a command that takes no arguments is typed in full", async () => {
    const v = mount("|");
    type(v, "\\alph");
    await popupOpen(v);

    type(v, "a");
    for (let i = 0; i < 20 && completionStatus(v.state) !== null; i++) await new Promise((r) => setTimeout(r, 25));

    expect(completionStatus(v.state)).toBeNull();
  });

  it("indents with Tab when no popup is open", () => {
    const v = mount("|plain");

    press(v, "Tab");

    expect(v.state.doc.toString()).toBe("  plain");
  });
});

describe("command snippets", () => {
  it.each(LATEX_COMMANDS.filter((c) => c.snippet).map((c) => [c.name, c.snippet!]))(
    "\\%s expands to the command with empty braces",
    (name, template) => {
      const v = mount("");

      snippet(template)(v, null, 0, 0);

      expect(v.state.doc.toString()).toMatch(new RegExp(`^\\\\${name}(\\{\\})+$`));
      expect(v.state.selection.ranges).toHaveLength(1);
    },
  );

  it("lists no command twice", () => {
    const names = LATEX_COMMANDS.map((c) => c.name);

    expect(new Set(names).size).toBe(names.length);
  });
});
