import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { StringStream, ensureSyntaxTree } from "@codemirror/language";
import { latexLanguage, latexStreamParser } from "./cmLatexLanguage";
import { scanLatex, isOpaqueAt } from "./latexScan";
import { TEMPLATE_LIKE_PREAMBLE } from "./latexFixtures";
import { LATEX_SKELETON } from "../../utils/latexSkeleton";

interface Token {
  text: string;
  style: string | null;
  from: number;
  to: number;
  /** Whether the tokenizer was in math when it read the token. */
  inMath: boolean;
}

/** Runs the tokenizer the way CodeMirror does: line by line, and `blankLine`
 * for a line of length zero only (a line of blanks goes through `token`). */
function tokenize(text: string): Token[] {
  const state = latexStreamParser.startState!(2);
  const tokens: Token[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    if (line.length === 0) {
      latexStreamParser.blankLine!(state, 2);
    } else {
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) {
        stream.start = stream.pos;
        const inMath = state.math !== null;
        const style = latexStreamParser.token(stream, state);
        if (stream.pos === stream.start) throw new Error(`tokenizer did not advance at "${line.slice(stream.pos)}"`);
        tokens.push({ text: stream.current(), style, from: offset + stream.start, to: offset + stream.pos, inMath });
      }
    }
    offset += line.length + 1;
  }
  return tokens;
}

/** The styles of the words of `text`, through the real language and its parse tree. */
function wordStyles(state: EditorState): Record<string, string | null> {
  const tree = ensureSyntaxTree(state, state.doc.length, 5000)!;
  const styles: Record<string, string | null> = {};
  const text = state.doc.toString();
  for (const match of text.matchAll(/[A-Za-z]+/g)) {
    const node = tree.resolveInner(match.index!, 1);
    styles[match[0]] = node.name === "Document" || node.name === "" ? null : node.name;
  }
  return styles;
}

/** Styled tokens only, as `[text, style]`. */
function styled(text: string): [string, string][] {
  return tokenize(text)
    .filter((t) => t.style !== null)
    .map((t) => [t.text, t.style!]);
}

function styleAt(tokens: Token[], pos: number): string | null {
  return tokens.find((t) => pos >= t.from && pos < t.to)?.style ?? null;
}

const ALLOWED_STYLES = new Set([
  "comment", "tagName", "bracket", "keyword", "atom", "string", "number", "operator", "variableName.special",
]);

describe("latexStreamParser, tokens", () => {
  it("colors commands, braces and comments", () => {
    expect(styled("\\textbf{bold} text % note")).toEqual([
      ["\\textbf", "tagName"], ["{", "bracket"], ["}", "bracket"], ["% note", "comment"],
    ]);
  });

  it("colors the name of an environment, a label, a reference and a package", () => {
    expect(styled("\\begin{itemize}\\label{sec:a}\\cref{a,b}\\usepackage[utf8]{inputenc}")).toEqual([
      ["\\begin", "tagName"], ["{", "bracket"], ["itemize", "atom"], ["}", "bracket"],
      ["\\label", "tagName"], ["{", "bracket"], ["sec:a", "atom"], ["}", "bracket"],
      ["\\cref", "tagName"], ["{", "bracket"], ["a,b", "atom"], ["}", "bracket"],
      ["\\usepackage", "tagName"], ["[", "bracket"], ["]", "bracket"], ["{", "bracket"], ["inputenc", "atom"], ["}", "bracket"],
    ]);
  });

  it("takes the star of a starred command as part of it, and of no other", () => {
    expect(styled("\\section*{A} \\alpha*")).toEqual([
      ["\\section*", "tagName"], ["{", "bracket"], ["}", "bracket"], ["\\alpha", "tagName"],
    ]);
  });

  it("does not start a comment at an escaped percent sign", () => {
    expect(styled("50\\% off")).toEqual([["\\%", "tagName"]]);
  });

  it.each([
    ["$a+1$", [["$", "keyword"], ["a", "variableName.special"], ["+", "operator"], ["1", "number"], ["$", "keyword"]]],
    ["$$x$$", [["$$", "keyword"], ["x", "variableName.special"], ["$$", "keyword"]]],
    ["\\(x\\)", [["\\(", "keyword"], ["x", "variableName.special"], ["\\)", "keyword"]]],
    ["\\[x\\]", [["\\[", "keyword"], ["x", "variableName.special"], ["\\]", "keyword"]]],
  ])("colors math in %s", (text, expected) => {
    expect(styled(text)).toEqual(expected);
  });

  it("colors math inside a math environment and leaves it at its end", () => {
    const tokens = styled("\\begin{align}\na &= 2 \\label{eq:a}\n\\end{align}\nb");

    expect(tokens).toEqual([
      ["\\begin", "tagName"], ["{", "bracket"], ["align", "atom"], ["}", "bracket"],
      ["a", "variableName.special"], ["&=", "operator"], ["2", "number"],
      ["\\label", "tagName"], ["{", "bracket"], ["eq:a", "atom"], ["}", "bracket"],
      ["\\end", "tagName"], ["{", "bracket"], ["align", "atom"], ["}", "bracket"],
    ]);
  });

  it("treats the text of \\text inside math as text, dollar signs included", () => {
    const tokens = styled("$a \\text{if $b$ so} c$ d");

    expect(tokens.filter(([, style]) => style === "variableName.special").map(([t]) => t)).toEqual(["a", "c"]);
    expect(tokens[tokens.length - 1]).toEqual(["$", "keyword"]);
  });

  it("does not mistake a line break with a length for display math", () => {
    expect(styled("a \\\\[2pt] b")).toEqual([["\\\\", "tagName"], ["[", "bracket"], ["]", "bracket"]]);
  });

  it("leaves inline math at a blank line", () => {
    const tokens = tokenize("a $ b\n\nc d");

    expect(tokens.filter((t) => t.text === "c" || t.text === "d").every((t) => t.style === null)).toBe(true);
  });

  it("leaves inline math at a line that holds only blanks", () => {
    const tokens = tokenize("a $ b\n   \nc d");

    expect(tokens.filter((t) => t.text === "c" || t.text === "d").every((t) => t.style === null)).toBe(true);
  });

  it("stays in a math environment across a blank line", () => {
    const tokens = tokenize("\\begin{align}\na\n\nb\n\\end{align}");

    expect(tokens.find((t) => t.text === "b")?.style).toBe("variableName.special");
  });

  it("goes on with the outer math after an unbalanced dollar sign in \\text", () => {
    const tokens = tokenize("$a \\text{costs $ b} c$ d");

    expect(tokens.find((t) => t.text === "c")?.style).toBe("variableName.special");
    expect(tokens.find((t) => t.text === "d")?.style).toBeNull();
  });

  it("closes math only with the delimiter that opened it", () => {
    const tokens = tokenize("\\[ a \\) b \\] c");

    expect(tokens.find((t) => t.text === "b")?.style).toBe("variableName.special");
    expect(tokens.find((t) => t.text === "c")?.style).toBeNull();
  });

  it("stays in a math environment when an environment inside it ends", () => {
    const tokens = tokenize("\\begin{align}\\begin{cases} a \\end{cases} b \\end{align} c");

    expect(tokens.find((t) => t.text === "b")?.style).toBe("variableName.special");
    expect(tokens.find((t) => t.text === "c")?.style).toBeNull();
  });

  it("colors the name after an optional argument that holds a group", () => {
    expect(styled("\\cite[{a}]{key}")).toContainEqual(["key", "atom"]);
  });

  it("leaves a math environment when an outer \\end closes it", () => {
    const tokens = tokenize("\\begin{a}\\begin{align} x \\end{a} y");

    expect(tokens.find((t) => t.text === "x")?.style).toBe("variableName.special");
    expect(tokens.find((t) => t.text === "y")?.style).toBeNull();
  });

  it.each([
    ["\\cite[p. 3]{key}", "key"],
    ["\\citep*{key}", "key"],
    ["\\input{sections/one}", "sections/one"],
    ["\\ref*{sec:a}", "sec:a"],
  ])("colors the name in %s", (text, name) => {
    expect(styled(text)).toContainEqual([name, "atom"]);
  });

  it.each(["\\label and {x}", "\\label\\foo{x}", "{\\label}{x}"])("colors no name in %s", (text) => {
    expect(styled(text).filter(([, style]) => style === "atom")).toEqual([]);
  });

  it("does not carry a name over to the next line", () => {
    const tokens = tokenize("\\ref{a\nplain words");

    expect(tokens.find((t) => t.text.includes("plain"))?.style).toBeNull();
  });

  it("colors \\verbatiminput as one command", () => {
    expect(styled("\\verbatiminput{a}")[0]).toEqual(["\\verbatiminput", "tagName"]);
  });
});

describe("latexStreamParser, paragraph breaks", () => {
  it.each([
    ["a pending argument", "\\label\n\n{x}", "x", null],
    ["an optional argument", "\\cite[\n\n\\begin{verbatim}\n$\n\\end{verbatim}", "$", "string"],
    ["a name", "\\ref{a\n\nb c", "b", null],
    ["an opaque argument", "\\url{a\n\n$x$", "x", "variableName.special"],
    ["text inside math", "$\\text{a\n\n$x$", "x", "variableName.special"],
  ])("end %s", (_label, text, probe, style) => {
    expect(tokenize(text).find((t) => t.text === probe)?.style).toBe(style);
  });
});

describe("latexStreamParser, definitions", () => {
  it("does not end the document at an \\end{document} inside a definition", () => {
    const tokens = tokenize("\\newcommand{\\finish}{\\end{document}}\n\\section{A}");

    expect(tokens[tokens.length - 3]).toMatchObject({ text: "{", style: "bracket" });
    expect(tokens.some((t) => t.style === "comment")).toBe(false);
  });

  it("does not enter math or verbatim at a \\begin inside a definition", () => {
    const text = "\\newcommand{\\be}{\\begin{equation}}\n\\def\\bv#1{\\begin{verbatim}}\n\\newcommand\\bx{\\begin{align}}\nplain $x$";
    const tokens = tokenize(text);

    expect(tokens.find((t) => t.text === "plain")?.style).toBeNull();
    expect(tokens.find((t) => t.text === "x")?.style).toBe("variableName.special");
  });

  it("reads the two bodies of \\newenvironment as definitions", () => {
    // The end comes before the begin, so a body that is not read as a
    // definition leaves the tokenizer in math.
    const tokens = tokenize("\\newenvironment{x}[1]{\\end{align}}{\\begin{align}}\nplain");

    expect(tokens.find((t) => t.text === "plain")).toMatchObject({ style: null, inMath: false });
  });

  it("reads both bodies of an xparse environment definition as definitions", () => {
    const tokens = tokenize("\\NewDocumentEnvironment{e}{m}{\\end{align}}{\\begin{align}}\nplain");

    expect(tokens.find((t) => t.text === "plain")).toMatchObject({ style: null, inMath: false });
  });

  it("reads the body of an xparse definition as a definition", () => {
    const tokens = tokenize("\\NewDocumentCommand{\\x}{m}{\\begin{align}}\nplain");

    expect(tokens.find((t) => t.text === "plain")).toMatchObject({ style: null, inMath: false });
  });

  it.each([
    ["text after the name", "\\newcommand{\\foo} text {\\begin{align}}\nword", "variableName.special"],
    ["a paragraph break before the body", "\\newcommand{\\foo}\n\n{\\begin{align}}\nword", "variableName.special"],
    ["nested braces inside the body", "\\newcommand{\\x}{{a}\\begin{align}}\nword", null],
    ["a group inside the optional default", "\\newcommand{\\x}[2][{a}]{\\begin{align}}\nword", null],
    ["a paragraph break inside the body", "\\newcommand{\\x}{a\n\n\\begin{align}}\nword", null],
  ])("handles %s", (_label, text, style) => {
    expect(tokenize(text).find((t) => t.text === "word")?.style ?? null).toBe(style);
  });

  it("reads environments again after a definition that defines something itself", () => {
    const text = "\\newcommand{\\settitle}[1]{\\def\\thetitle{#1}}\n\\begin{align}\nword\n\\end{align}\n\\newcommand{\\a}{\\newcommand{\\b}{c}}\n\\begin{verbatim}\n$\n\\end{verbatim}";
    const tokens = tokenize(text);

    expect(tokens.find((t) => t.text === "word")?.style).toBe("variableName.special");
    expect(tokens.find((t) => t.text === "$")?.style).toBe("string");
  });

  it("goes back to reading environments after the definition", () => {
    const tokens = tokenize("\\newcommand{\\x}{\\href{a%b}{c}}\n\\begin{align}\ny\n\\end{align}\nz");

    expect(tokens.find((t) => t.text === "y")?.style).toBe("variableName.special");
    expect(tokens.find((t) => t.text === "z")?.style).toBeNull();
  });
});

describe("latexLanguage, through CodeMirror's parser", () => {
  it("ends math at a line of blanks, as the scanner does", () => {
    const state = EditorState.create({ doc: "a $ b\n   \nc d $x$ e", extensions: [latexLanguage] });

    expect(wordStyles(state)).toMatchObject({ c: null, d: null, x: "variableName.special", e: null });
  });

  it("treats a line that holds only a no-break space as text, as the scanner does", () => {
    const state = EditorState.create({ doc: "a $ b\n\u00a0\nc $x$", extensions: [latexLanguage] });

    // Still inside the math opened on the first line: c is math, x is not.
    expect(wordStyles(state)).toMatchObject({ c: "variableName.special", x: null });
  });

  it("gives the same result as a fresh parse after edits in the middle of a long document", () => {
    const block = "\\begin{itemize}\n\\item word $x$\n\\begin{align}\na &= b\n\\end{align}\n\\end{itemize}\nplain text here\n";
    const doc = block.repeat(400);
    const leaves = (state: EditorState) => {
      const out: string[] = [];
      ensureSyntaxTree(state, state.doc.length, 10_000)!.iterate({
        enter(node) { if (!node.node.firstChild && node.name !== "Document") out.push(`${node.from}:${node.to}:${node.name}`); },
      });
      return out;
    };
    let state = EditorState.create({ doc, extensions: [latexLanguage] });
    ensureSyntaxTree(state, state.doc.length, 10_000);
    const at = doc.indexOf("\\begin{align}", doc.length / 2);

    for (const change of [{ from: at, to: at + 13, insert: "" }, { from: at, insert: "\\begin{align}" }, { from: at + 20, insert: " c " }]) {
      state = state.update({ changes: change }).state;
      expect(leaves(state)).toEqual(leaves(EditorState.create({ doc: state.doc, extensions: [latexLanguage] })));
    }
  });

  it("gives the same result after an edit as a fresh parse of the edited text", () => {
    const before = EditorState.create({
      doc: "\\begin{align}\na\n\\end{align}\n\\begin{itemize}\n\\item b $c$\n\\end{itemize}\ntail",
      extensions: [latexLanguage],
    });
    ensureSyntaxTree(before, before.doc.length, 5000);

    const edited = before.update({ changes: { from: before.doc.length, insert: " $z$ more" } }).state;
    const fresh = EditorState.create({ doc: edited.doc, extensions: [latexLanguage] });

    expect(wordStyles(edited)).toEqual(wordStyles(fresh));
    expect(wordStyles(edited)).toMatchObject({ a: "variableName.special", z: "variableName.special", more: null });
  });
});

describe("latexStreamParser, verbatim", () => {
  it.each(["verbatim", "lstlisting", "minted", "comment"])("colors the content of %s as a string", (name) => {
    const tokens = styled(`\\begin{${name}}\n$ % \\cmd {\n\\end{${name}}\n\\after`);

    expect(tokens).toEqual([
      ["\\begin", "tagName"], ["{", "bracket"], [name, "atom"], ["}", "bracket"],
      ["$ % \\cmd {", "string"],
      ["\\end", "tagName"], ["{", "bracket"], [name, "atom"], ["}", "bracket"],
      ["\\after", "tagName"],
    ]);
  });

  it("colors the content of \\verb as a string", () => {
    expect(styled("\\verb|$HOME {| x")).toEqual([["\\verb", "tagName"], ["|$HOME {|", "string"]]);
  });

  it.each([
    ["\\lstinline|a % b { $|", "|a % b { $|"],
    ["\\lstinline[language=C]!a % b!", "!a % b!"],
    ["\\mintinline{python}|a % b|", "|a % b|"],
    ["\\mintinline{python}{a % b}", "a % b"],
    ["\\url{a{b}c%d}", "a{b}c%d"],
    ["\\url{a\\}%b}", "a\\}%b"],
  ])("colors the code or address in %s as one string", (text, code) => {
    const tokens = styled(`${text} \\after`);

    expect(tokens.filter(([, style]) => style === "string")).toEqual([[code, "string"]]);
    expect(tokens.filter(([, style]) => style === "comment")).toEqual([]);
    expect(tokens[tokens.length - 1]).toEqual(["\\after", "tagName"]);
  });

  it("allows blanks between \\verb or \\lstinline and the delimiter", () => {
    expect(styled("\\verb |a{b| x \\lstinline |if {| y").filter(([, style]) => style === "string")).toEqual([
      ["|a{b|", "string"], ["|if {|", "string"],
    ]);
  });

  it("looks for the delimiter of \\verb and of delimited code on the line of the command only", () => {
    const verb = tokenize("\\let\\oldverb\\verb\n$x$ y");
    const code = styled("\\lstinline\n|if (x) {|");

    expect(verb.find((t) => t.text === "x")?.style).toBe("variableName.special");
    expect(verb.find((t) => t.text === "y")?.style).toBeNull();
    expect(code.filter(([, style]) => style === "string")).toEqual([]);
  });

  it("reads code in braces that starts on the line after its command", () => {
    const tokens = styled("\\lstinline\n{a % b} \\label{x}");

    expect(tokens.filter(([, style]) => style === "comment")).toEqual([]);
    expect(tokens).toContainEqual(["a % b", "string"]);
    expect(tokens).toContainEqual(["x", "atom"]);
  });

  it("does not open an optional argument after \\verb", () => {
    expect(styled("\\verb[ \\cite{key}")).toContainEqual(["key", "atom"]);
  });

  it("leaves \\verb without a closing delimiter on the line as it is", () => {
    const tokens = styled("\\verb|abc\n\\after");

    expect(tokens.filter(([, style]) => style === "string")).toEqual([]);
    expect(tokens[tokens.length - 1]).toEqual(["\\after", "tagName"]);
  });

  it.each(["\\url{a%b$c}", "\\href{a%b}{text}", "\\path{a%b}", "\\lstinline{a%b}"])(
    "colors the argument of %s as a string",
    (text) => {
      const tokens = styled(`${text} \\after`);

      expect(tokens.filter(([, style]) => style === "comment")).toEqual([]);
      expect(tokens.find(([, style]) => style === "string")?.[0]).toMatch(/^a%b/);
      expect(tokens[tokens.length - 1]).toEqual(["\\after", "tagName"]);
    },
  );

  it("colors everything after \\end{document} as a comment", () => {
    const tokens = styled("\\end{document} tail\n\\begin{x} $");

    expect(tokens.slice(4)).toEqual([[" tail", "comment"], ["\\begin{x} $", "comment"]]);
  });
});

describe("latexStreamParser, verbatim environments the document defines", () => {
  it.each([
    ["\\lstnewenvironment{code}[1][]{\\lstset{language=C,#1}}{}", "code"],
    ["\\DefineVerbatimEnvironment{code}{Verbatim}{frame=single}", "code"],
    ["\\newtcblisting{code}{listing only}", "code"],
    ["\\newminted{python}{linenos}", "pythoncode"],
    ["\\newminted[py]{python}{linenos}", "py"],
  ])("colors the content of an environment defined by %s as verbatim", (definition, name) => {
    const text = `${definition}\n\\begin{${name}}\nif (x) { $y % z\n\\end{${name}}\nafter $w$`;
    const tokens = tokenize(text);

    expect(styleAt(tokens, text.indexOf("if (x)"))).toBe("string");
    expect(styleAt(tokens, text.indexOf("% z"))).toBe("string");
    expect(styleAt(tokens, text.indexOf("after"))).toBeNull();
    expect(styleAt(tokens, text.indexOf("$w$"))).toBe("keyword");
  });

  it("reads the environment as LaTeX when nothing defined it", () => {
    const text = "\\begin{code}\nif % z\n\\end{code}";

    expect(styleAt(tokenize(text), text.indexOf("% z"))).toBe("comment");
  });

  it("does not switch to math or verbatim inside the code a listing environment runs", () => {
    const text = "\\lstnewenvironment{code}{\\begin{verbatim}}{\\end{verbatim}}\nplain % note";

    expect(styleAt(tokenize(text), text.indexOf("% note"))).toBe("comment");
    expect(styleAt(tokenize(text), text.indexOf("plain"))).toBeNull();
  });

  it("defines both forms of a minted environment, and only the given name when one is given", () => {
    const starred = "\\newminted{python}{}\n\\begin{pythoncode*}{linenos}\nx % z\n\\end{pythoncode*}";
    const named = "\\newminted[py]{python}{}\n\\begin{pythoncode}\nx % z\n\\end{pythoncode}";

    expect(styleAt(tokenize(starred), starred.indexOf("% z"))).toBe("string");
    expect(styleAt(tokenize(named), named.indexOf("% z"))).toBe("comment");
  });

  it.each(["\\newminted[my py]{python}{}", "\\newminted[py\n]{python}{}"])(
    "defines nothing when the given name is not a plain word on the line: %s",
    (definition) => {
      const text = `${definition}\n\\begin{pythoncode}\nx % z\n\\end{pythoncode}`;

      expect(styleAt(tokenize(text), text.indexOf("% z"))).toBe("comment");
      expect(scanLatex(text).opaque.map((r) => text.slice(r.from, r.to))).toEqual(["% z"]);
    },
  );

  it("takes both groups after the name of a listing environment for definition code", () => {
    const text = "\\lstnewenvironment{code}{}{\\begin{verbatim}}\nplain % note";

    expect(styleAt(tokenize(text), text.indexOf("% note"))).toBe("comment");
  });

  it("keeps at most fifty defined names", () => {
    const names = Array.from({ length: 51 }, (_, i) => `env${"abcdefghij"[Math.floor(i / 10)]}${"abcdefghij"[i % 10]}`);
    const definitions = names.map((name) => `\\lstnewenvironment{${name}}{}{}`).join("\n");
    const use = (name: string) => `${definitions}\n\\begin{${name}}\nx % z\n\\end{${name}}`;

    expect(styleAt(tokenize(use(names[49])), use(names[49]).indexOf("% z"))).toBe("string");
    expect(styleAt(tokenize(use(names[50])), use(names[50]).indexOf("% z"))).toBe("comment");
  });

  it("reads an optional argument of \\newminted that never closes in linear time", () => {
    const text = `\\newminted[${" ".repeat(20000)}x`;
    const started = performance.now();

    tokenize(text);

    expect(performance.now() - started).toBeLessThan(500);
  });

  it("never makes `document` verbatim", () => {
    const text = "\\lstnewenvironment{document}{}{}\n\\begin{document}\nplain % note";

    expect(styleAt(tokenize(text), text.indexOf("plain"))).toBeNull();
  });
});

describe("latexStreamParser, robustness", () => {
  const VALID = [
    "$x. y$", "\\[ a \\\\ b \\]", "$ação + é$", "text ] with a bracket", "\\footnote{one\n\ntwo}",
    "`quoted' and ``double''", "R\\$ 50", "\\left\\{ x \\right\\}", "a & b \\\\ \\hline", "#1 ~ ^ _",
    TEMPLATE_LIKE_PREAMBLE, LATEX_SKELETON,
  ];

  it.each(VALID.map((text) => [text.slice(0, 30).replace(/\n/g, " "), text]))(
    "emits only known styles for %s",
    (_label, text) => {
      for (const token of tokenize(text)) {
        if (token.style !== null) expect(ALLOWED_STYLES.has(token.style)).toBe(true);
      }
    },
  );

  it("always advances, whatever the input", () => {
    expect(() => tokenize("\\\n$\n{\n}\n[\n]\n%\n\\verb\n\\verb|\n\\begin{\n\\end{verbatim")).not.toThrow();
  });
});

describe("latexStreamParser and scanLatex agree on what is math", () => {
  const MATH_FIXTURE = [
    "text $a+b$ more \\(c\\) and \\[ d \\]",
    "$$ e $$ then R\\$ 5 and $f \\text{ if $g$ } h$",
    "\\begin{align}",
    "i &= j \\label{eq} \\\\",
    "\\end{align}",
    "open $ k",
    "",
    "after l % $m$",
    "\\newcommand{\\be}{\\begin{equation}} n",
    "\\verb|$o$| p",
  ].join("\n");

  it.each([
    ["a document with every kind of math", MATH_FIXTURE],
    ["the template-like preamble", TEMPLATE_LIKE_PREAMBLE],
  ])("in %s", (_label, text) => {
    const doc = scanLatex(text);
    const tokens = tokenize(text);
    // Content positions only: the scanner's ranges include the delimiters and
    // the \begin and \end commands, which the tokenizer reads before it enters
    // and after it leaves math.
    const content = doc.math.map((m) => {
      if (m.environment === null) {
        const width = text.startsWith("$$", m.range.from) || text[m.range.from] === "\\" ? 2 : 1;
        return { from: m.range.from + width, to: m.range.to - width };
      }
      const environment = doc.environments.find((e) => e.begin.from === m.range.from)!;
      return { from: environment.begin.to, to: environment.end.from };
    });
    const inScannerMath = (pos: number) => content.some((r) => pos >= r.from && pos < r.to);
    const nearDelimiter = (pos: number) => doc.math.some((m) => pos >= m.range.from && pos < m.range.to) && !inScannerMath(pos);

    for (const token of tokens) {
      if (token.text.trim() === "" || nearDelimiter(token.from) || isOpaqueAt(doc, token.from)) continue;
      // An unclosed `$` is math for the tokenizer until the paragraph ends; the
      // scanner records no range for it. Skip the paragraph that has one.
      if (text.slice(text.lastIndexOf("\n\n", token.from) + 1, token.from).includes("open $")) continue;
      expect(token.inMath, `at ${token.from}: ${JSON.stringify(token.text)}`).toBe(inScannerMath(token.from));
    }
  });
});

describe("latexStreamParser and scanLatex agree on what is opaque", () => {
  it.each([
    ["the template-like preamble", TEMPLATE_LIKE_PREAMBLE],
    ["verbatim and comments", "a % c\n\\begin{verbatim}\n$ {\n\\end{verbatim}\n\\url{x%y} \\verb|a%b| z\n\\end{document}\ntail"],
    ["verbatim environments the document defines", [
      "\\lstnewenvironment{code}[1][]{\\lstset{language=C,#1}}{}",
      "\\newminted{python}{}",
      "\\newminted[sh]{bash}{}",
      "\\DefineVerbatimEnvironment{out}{Verbatim}{frame=single}",
      "\\begin{code}",
      "if (x) { % a",
      "\\end{code}",
      "\\begin{pythoncode}",
      "d = {'a': 1 $",
      "\\end{pythoncode}",
      "\\begin{sh}",
      "echo ${x} }",
      "\\end{sh}",
      "\\begin{out}",
      "100% }",
      "\\end{out}",
      "\\begin{tcblisting}{}",
      "\\textbf{x} } %",
      "\\end{tcblisting}",
      "text $y$ % note",
    ].join("\n")],
  ])("in %s", (_label, text) => {
    const doc = scanLatex(text);
    const tokens = tokenize(text);

    for (let pos = 0; pos < text.length; pos++) {
      if (text[pos] === "\n") continue;
      const style = styleAt(tokens, pos);
      if (isOpaqueAt(doc, pos)) expect(["comment", "string"], `at ${pos}: ${JSON.stringify(text.slice(pos, pos + 12))}`).toContain(style);
      if (style === "comment") expect(isOpaqueAt(doc, pos), `at ${pos}: ${JSON.stringify(text.slice(pos, pos + 12))}`).toBe(true);
    }
  });
});
