import { describe, it, expect } from "vitest";
import { scanLatex, isOpaqueAt, isCursorInOpaque, emptyLatexDoc, latexOutline, EMPTY_LATEX_DOC, type Range } from "./latexScan";
import { LATEX_SKELETON } from "../../utils/latexSkeleton";
import { TEMPLATE_LIKE_PREAMBLE } from "./latexFixtures";

/** The text a range covers. */
function cut(text: string, range: Range): string {
  return text.slice(range.from, range.to);
}

function problems(text: string) {
  return scanLatex(text).problems.map((p) => [p.kind, p.name ?? cut(text, p.range)]);
}

describe("scanLatex, environments", () => {
  it("pairs nested environments with their begin and end commands", () => {
    const text = "\\begin{itemize}\n\\item a\n\\begin{center}x\\end{center}\n\\end{itemize}";
    const doc = scanLatex(text);

    expect(doc.environments.map((e) => [e.name, cut(text, e.begin), cut(text, e.end)])).toEqual([
      ["itemize", "\\begin{itemize}", "\\end{itemize}"],
      ["center", "\\begin{center}", "\\end{center}"],
    ]);
    expect(doc.problems).toEqual([]);
  });

  it("accepts starred names and a begin with further arguments", () => {
    const text = "\\begin{tabular*}{\\linewidth}{ll}\na & b\n\\end{tabular*}";

    expect(scanLatex(text).environments.map((e) => e.name)).toEqual(["tabular*"]);
    expect(problems(text)).toEqual([]);
  });

  it("reports a begin that is never closed", () => {
    expect(problems("\\begin{itemize}\n\\item a\n")).toEqual([["unclosed-begin", "itemize"]]);
  });

  it("reports an end that has no begin", () => {
    expect(problems("text\n\\end{itemize}\n")).toEqual([["unmatched-end", "itemize"]]);
  });

  it("reports the inner environment once when an end closes an outer one", () => {
    const text = "\\begin{a}\n\\begin{b}\n\\end{a}\nafter";
    const doc = scanLatex(text);

    expect(problems(text)).toEqual([["unclosed-begin", "b"]]);
    expect(doc.environments.map((e) => e.name)).toEqual(["a"]);
  });

  it("pairs the inner of two same-name environments with the only end", () => {
    const text = "\\begin{itemize}\n\\begin{itemize}\n\\end{itemize}\n";
    const doc = scanLatex(text);

    expect(doc.environments).toHaveLength(1);
    expect(doc.environments[0].begin.from).toBe(text.lastIndexOf("\\begin"));
    expect(problems(text)).toEqual([["unclosed-begin", "itemize"]]);
  });

  it("keeps braces and environments apart, so a definition with a lone begin raises nothing", () => {
    const text = [
      "\\newenvironment{boxed}{\\begin{center}\\bfseries}{\\end{center}}",
      "\\newcommand{\\be}{\\begin{equation}}",
      "\\newcommand{\\ee}{\\end{equation}}",
      "\\def\\bi{\\begin{itemize}}",
      "\\def\\ei#1{\\end{itemize}}",
    ].join("\n");

    expect(problems(text)).toEqual([]);
    expect(scanLatex(text).environments).toEqual([]);
  });

  it("records the document environment and ignores everything after its end", () => {
    const text = "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n\\end{itemize} } $ stray";
    const doc = scanLatex(text);

    expect(cut(text, doc.documentclass!)).toBe("\\documentclass");
    expect(cut(text, doc.beginDocument!)).toBe("\\begin{document}");
    expect(cut(text, doc.endDocument!)).toBe("\\end{document}");
    expect(doc.problems).toEqual([]);
    expect(isOpaqueAt(doc, text.indexOf("stray"))).toBe(true);
  });
});

describe("scanLatex, braces", () => {
  it("reports a closing brace with no opening one and an opening one never closed", () => {
    expect(problems("a } b")).toEqual([["unmatched-brace", "}"]]);
    expect(problems("\\textbf{a")).toEqual([["unclosed-brace", "{"]]);
  });

  it("does not count escaped braces", () => {
    expect(problems("$\\left\\{ x \\right\\}$ and \\{ alone")).toEqual([]);
  });
});

describe("scanLatex, comments and verbatim", () => {
  it("hides commands and braces in a comment", () => {
    const text = "a % \\begin{x} { $\nb";
    const doc = scanLatex(text);

    expect(doc.problems).toEqual([]);
    expect(doc.opaque.map((r) => cut(text, r))).toEqual(["% \\begin{x} { $"]);
  });

  it("does not start a comment at an escaped percent sign", () => {
    const text = "50\\% of \\textbf{it}";

    expect(scanLatex(text).opaque).toEqual([]);
    expect(scanLatex(text).styled).toHaveLength(1);
  });

  it.each(["verbatim", "verbatim*", "Verbatim", "lstlisting", "minted", "comment", "filecontents"])(
    "ignores the content of %s",
    (name) => {
      const text = `\\begin{${name}}\n\\end{itemize} { $ %\n\\end{${name}}\nafter \\label{a}`;
      const doc = scanLatex(text);

      expect(doc.problems).toEqual([]);
      expect(doc.environments.map((e) => e.name)).toEqual([name]);
      expect(doc.labels.map((l) => l.name)).toEqual(["a"]);
      expect(isOpaqueAt(doc, text.indexOf("{ $"))).toBe(true);
    },
  );

  it("treats an unterminated verbatim as unclosed and opaque to the end", () => {
    const text = "\\begin{verbatim}\n\\label{a} {";
    const doc = scanLatex(text);

    expect(problems(text)).toEqual([["unclosed-begin", "verbatim"]]);
    expect(doc.labels).toEqual([]);
    expect(isOpaqueAt(doc, text.length - 1)).toBe(true);
  });

  it("ignores the content of \\verb up to its delimiter", () => {
    const text = "\\verb|$HOME {| and \\verb*+a%b+ then $x$";
    const doc = scanLatex(text);

    expect(doc.problems).toEqual([]);
    expect(doc.math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
    expect(doc.opaque.map((r) => cut(text, r))).toEqual(["$HOME {", "a%b"]);
  });

  it.each([
    ["\\url{http://a.b/c%20d$e}", "http://a.b/c%20d$e"],
    ["\\href{http://a.b/c%20d}{text}", "http://a.b/c%20d"],
    ["\\path{a%b}", "a%b"],
    ["\\lstinline{a % b}", "a % b"],
    ["\\mintinline{python}{a % b}", "a % b"],
  ])("reads the argument of %s as plain text", (text, inner) => {
    const doc = scanLatex(`${text} \\label{after}`);

    expect(doc.problems).toEqual([]);
    expect(doc.opaque.map((r) => cut(`${text} \\label{after}`, r))).toEqual([inner]);
    expect(doc.labels.map((l) => l.name)).toEqual(["after"]);
  });

  it("finds an opaque position by binary search and rejects the others", () => {
    const text = "a % one\nb % two\nc";
    const doc = scanLatex(text);

    expect(isOpaqueAt(doc, text.indexOf("one"))).toBe(true);
    expect(isOpaqueAt(doc, text.indexOf("two"))).toBe(true);
    expect(isOpaqueAt(doc, text.indexOf("b"))).toBe(false);
    expect(isOpaqueAt(doc, 0)).toBe(false);
    expect(isOpaqueAt(doc, text.length)).toBe(false);
  });
});

describe("scanLatex, verbatim environments the document defines", () => {
  const CODE = "if (x) { $ \\label{no} %";

  it.each([
    ["\\lstnewenvironment{code}{\\lstset{language=C}}{}", "code"],
    ["\\lstnewenvironment{code}[1][]{\\lstset{language=C,#1}}{}", "code"],
    ["\\DefineVerbatimEnvironment{code}{Verbatim}{frame=single}", "code"],
    ["\\RecustomVerbatimEnvironment{code}{Verbatim}{}", "code"],
    ["\\newtcblisting{code}{listing only}", "code"],
    ["\\newminted{python}{linenos}", "pythoncode"],
    ["\\newminted[py]{python}{linenos}", "py"],
  ])("reads nothing inside an environment defined by %s", (definition, name) => {
    const text = `${definition}\n\\begin{${name}}\n${CODE}\n\\end{${name}}\nafter $y$`;
    const doc = scanLatex(text);

    expect(doc.problems).toEqual([]);
    expect(doc.labels).toEqual([]);
    expect(doc.environments.map((e) => e.name)).toEqual([name]);
    expect(doc.math.map((m) => cut(text, m.range))).toEqual(["$y$"]);
    expect(isOpaqueAt(doc, text.indexOf("if (x)"))).toBe(true);
    expect(isOpaqueAt(doc, text.indexOf("after"))).toBe(false);
  });

  it("reads the environment as LaTeX before its definition and without one", () => {
    expect(problems(`\\begin{code}\n${CODE}\n\\end{code}`).length).toBeGreaterThan(0);
    expect(problems(`\\begin{code}\n{\n\\end{code}\n\\lstnewenvironment{code}{}{}`)).toEqual([["unclosed-brace", "{"]]);
  });

  it("matches no environment inside the code that a listing environment runs", () => {
    const text = "\\lstnewenvironment{code}{\\begin{center}}{\\end{center}}\n\\begin{code}\n{\n\\end{code}";

    expect(problems(text)).toEqual([]);
  });

  it("never makes `document` verbatim, nor a name that is not a plain word", () => {
    const text = "\\lstnewenvironment{document}{}{}\n\\lstnewenvironment{a b}{}{}\n\\begin{document}\n\\label{x}\n\\begin{a b}\n\\label{y}\n\\end{a b}\n\\end{document}";

    expect(scanLatex(text).labels.map((l) => l.name)).toEqual(["x", "y"]);
  });

  it("does not define an environment from a definer that sits inside a definition", () => {
    const text = "\\newcommand{\\setup}{\\lstnewenvironment{code}{}{}}\n\\begin{code}\n\\label{x}\n\\end{code}";

    expect(scanLatex(text).labels.map((l) => l.name)).toEqual(["x"]);
  });

  it("keeps reading the text of a paragraph that holds class options left open", () => {
    const text = "\\documentclass[a4paper\n\\section{A}\\label{a} $x$\n\\newcommand{\\R}{x}";
    const doc = scanLatex(text);

    expect(doc.sections.map((s) => s.title)).toEqual(["A"]);
    expect(doc.labels.map((l) => l.name)).toEqual(["a"]);
    expect(doc.math).toHaveLength(1);
    expect(doc.macros.map((m) => m.name)).toEqual(["\\R"]);
  });

  it("defines both forms of a minted environment, and only the given name when one is given", () => {
    const starred = "\\newminted{python}{}\n\\begin{pythoncode*}{linenos}\n{\n\\end{pythoncode*}";
    const named = "\\newminted[py]{python}{}\n\\begin{pythoncode}\n{\n\\end{pythoncode}";

    expect(problems(starred)).toEqual([]);
    expect(problems(named)).toEqual([["unclosed-brace", "{"]]);
  });

  it("takes both groups after the name of a listing environment for definition code", () => {
    expect(problems("\\lstnewenvironment{code}{}{\\end{center}}\ntext")).toEqual([]);
    expect(problems("\\lstnewenvironment{code}{}{}{\\end{center}}")).toEqual([["unmatched-end", "center"]]);
  });

  it("keeps at most fifty defined names", () => {
    const names = Array.from({ length: 51 }, (_, i) => `env${"abcdefghij"[Math.floor(i / 10)]}${"abcdefghij"[i % 10]}`);
    const definitions = names.map((name) => `\\lstnewenvironment{${name}}{}{}`).join("\n");
    const use = (name: string) => `${definitions}\n\\begin{${name}}\n{\n\\end{${name}}`;

    expect(problems(use(names[49]))).toEqual([]);
    expect(problems(use(names[50]))).toEqual([["unclosed-brace", "{"]]);
  });

  it("reads tcblisting as verbatim", () => {
    expect(problems("\\begin{tcblisting}{}\n\\textbf{x} }\n\\end{tcblisting}")).toEqual([]);
  });
});

describe("scanLatex, labels the text does not show", () => {
  it.each([
    ["\\begin{lstlisting}[caption={C, D},label={lst:a}]\nx\n\\end{lstlisting}", ["lst:a"]],
    ["\\begin{lstlisting}[label=lst:a, caption=C]\nx\n\\end{lstlisting}", ["lst:a"]],
    ["\\lstinputlisting[label=lst:b]{a.c}", ["lst:b"]],
    ["\\begin{theorem}[name=Foo, label = thm:a]\nT\n\\end{theorem}", ["thm:a"]],
    ["\\begin{tcolorbox}[title=T,label={box:a}]\nT\n\\end{tcolorbox}", ["box:a"]],
    ["\\includegraphics[width=3cm]{a} and [a label] and [xlabel=3]", []],
    ["% \\begin{theorem}[label=no]", []],
  ])("records the label= keys of %s", (text, names) => {
    const doc = scanLatex(text);

    expect(doc.optionLabels.map((l) => l.name)).toEqual(names);
    expect(doc.optionLabels.map((l) => cut(text, l.range))).toEqual(names);
    expect(doc.labels).toEqual([]);
  });

  it.each([
    ["options written one to a line", "\\begin{lstlisting}[caption={C},\n    label={lst:a},\n    language=C]\nx\n\\end{lstlisting}", ["lst:a"]],
    ["a bracket inside the options", "\\begin{theorem}[name={Array a[i]}, label=thm:a]\nT\n\\end{theorem}", ["thm:a"]],
    ["a stray bracket earlier in the paragraph", "On [0, 1) we have\n\\begin{theorem}[label=thm:a]\nT\n\\end{theorem}", ["thm:a"]],
    ["\\lstset", "\\lstset{caption=C, label=lst:b}\\lstinputlisting{a.c}", ["lst:b"]],
  ])("records the label= key with %s", (_label, text, names) => {
    expect(scanLatex(text).optionLabels.map((l) => l.name)).toEqual(names);
  });

  it("reads \\documentclass followed by a long run of blanks in linear time", () => {
    const text = `\\documentclass${" ".repeat(200000)}x`;
    const started = performance.now();

    expect(scanLatex(text).labelsFromElsewhere).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("reads a long run of blanks in the optional name of \\newminted in linear time", () => {
    const text = `\\newminted[a${" ".repeat(200000)}b]{python}{}`;
    const started = performance.now();

    scanLatex(text);

    expect(performance.now() - started).toBeLessThan(500);
  });

  it("looks for the options of a verbatim environment no further than its end", () => {
    const text = "\\begin{lstlisting}[caption=C\nx\n\\end{lstlisting}\n\\begin{theorem}[label=thm:a]\nT]\n\\end{theorem}";

    expect(scanLatex(text).optionLabels.map((l) => l.name)).toEqual(["thm:a"]);
  });

  it("does not read a bracket across a paragraph", () => {
    expect(scanLatex("[label=a\n\nmore ]").optionLabels).toEqual([]);
  });

  it("reads each bracket once, however many are left open", () => {
    const text = `${"[label=a ".repeat(20000)}]`;
    const started = performance.now();

    expect(scanLatex(text).optionLabels.map((l) => l.name)).toEqual(["a"]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it.each([
    "\\documentclass[../main.tex]{subfiles}",
    "\\import{sections/}{one}",
    "\\subimport{sections/}{one}",
    "\\includefrom{sections/}{one}",
    "\\input sections/one",
    "\\externaldocument{other}",
    "\\newcommand{\\eqlabel}[1]{\\label{eq:#1}}",
    "\\def\\mark{\\label{here}}",
    "\\newenvironment{thm}{\\begin{theorem}\\label{t}}{\\end{theorem}}",
    "\\documentclass{subfiles}",
    "\\documentclass [../main] { subfiles }",
    "\\begin{document}\n\\begin{example}\n\\end{document}\n\\end{example}\n\\section{Later}\\label{sec:later}",
  ])("knows that labels can come from elsewhere after %s", (text) => {
    expect(scanLatex(text).labelsFromElsewhere).toBe(true);
  });

  it.each([
    "\\documentclass[12pt]{article}",
    "\\input{sections/one}",
    "\\input\n{sections/one}",
    "\\input % later\n{sections/one}",
    "\\section{A}\\label{a} \\ref{a}",
    "\\newcommand{\\R}{\\mathbb{R}}",
    "% \\import{a}{b}",
    "\\input\\jobname",
    "\\documentclass{article}\n\\begin{document}\nText\n\\end{document}\nnotes, no label",
    "\\documentclass{subfilesx}",
    "\\documentclass[subfiles]{article}",
  ])("does not say so for %s", (text) => {
    expect(scanLatex(text).labelsFromElsewhere).toBe(false);
  });
});

describe("isCursorInOpaque", () => {
  it("counts the end of a comment, and not the start of the next line", () => {
    const text = "a % note\nb";
    const doc = scanLatex(text);

    expect(isCursorInOpaque(doc, text.indexOf("\n"), 0)).toBe(true);
    expect(isCursorInOpaque(doc, text.indexOf("b"), text.indexOf("b"))).toBe(false);
    expect(isCursorInOpaque(doc, 1, 0)).toBe(false);
  });
});

describe("scanLatex, sections", () => {
  it("records levels, titles and positions", () => {
    const text = "\\part{P}\n\\chapter{C}\n\\section{One}\n\\subsection*{Two}\n\\subsubsection[Short]{Three \\emph{long}}\n\\paragraph{Four}\n\\subparagraph{Five}";
    const doc = scanLatex(text);

    expect(doc.sections.map((s) => [s.level, s.title])).toEqual([
      [0, "P"], [1, "C"], [2, "One"], [3, "Two"], [4, "Three \\emph{long}"], [5, "Four"], [6, "Five"],
    ]);
    expect(doc.sections[2].from).toBe(text.indexOf("\\section"));
    expect(cut(text, doc.sections[2].titleRange)).toBe("One");
  });

  it("does not take a sectioning command used as an argument for a section", () => {
    const text = "\\titleformat{\\section}{\\Large}{\\thesection}{1em}{}\n\\renewcommand{\\section}{x}\n\\titlespacing*{\\subsection}{0pt}{1em}{1em}\n\\section{Real}";

    expect(scanLatex(text).sections.map((s) => s.title)).toEqual(["Real"]);
  });

  it("does not take a sectioning command without a title for a section", () => {
    expect(scanLatex("\\section\n\ntext").sections).toEqual([]);
  });

  it("records the end of the environment a section sits in, except for document", () => {
    const text = "\\begin{document}\n\\section{A}\n\\begin{frame}\n\\section{B}\n\\end{frame}\n\\end{document}";
    const doc = scanLatex(text);

    expect(doc.sections.map((s) => [s.title, s.containerEnd])).toEqual([
      ["A", null],
      ["B", text.indexOf("\\end{frame}")],
    ]);
  });
});

describe("scanLatex, labels, references, citations, inputs", () => {
  it("records labels with the range of the name", () => {
    const text = "\\label{ sec:a }";
    const doc = scanLatex(text);

    expect(doc.labels).toEqual([{ name: "sec:a", range: { from: 8, to: 13 } }]);
  });

  it("splits comma lists in references and keeps each range", () => {
    const text = "\\cref{a, b} \\eqref{c} \\ref{d}";
    const doc = scanLatex(text);

    expect(doc.refs.map((r) => r.name)).toEqual(["a", "b", "c", "d"]);
    expect(doc.refs.map((r) => cut(text, r.range))).toEqual(["a", "b", "c", "d"]);
  });

  it("reads citations with optional arguments and a star", () => {
    const doc = scanLatex("\\cite{a} \\citep[see][p.~3]{b,c} \\citet*{d} \\bibitem{a} \\bibitem[Lab]{b}");

    expect(doc.cites.map((c) => c.name)).toEqual(["a", "b", "c", "d"]);
    expect(doc.bibitems).toEqual(["a", "b"]);
  });

  it("skips names that hold a macro parameter", () => {
    const doc = scanLatex("\\newcommand{\\fig}[1]{\\label{fig:#1}\\ref{fig:#1}}");

    expect(doc.labels).toEqual([]);
    expect(doc.refs).toEqual([]);
  });

  it("records input, include and subfile paths", () => {
    const text = "\\input{sections/one}\n\\include{two}\n\\subfile{three.tex}";
    const doc = scanLatex(text);

    expect(doc.inputs.map((i) => i.path)).toEqual(["sections/one", "two", "three.tex"]);
    expect(cut(text, doc.inputs[0].range)).toBe("sections/one");
  });

  it("drops a pending argument when other text comes first", () => {
    expect(scanLatex("\\label and then {x}").labels).toEqual([]);
    expect(scanLatex("\\label\n\n{x}").labels).toEqual([]);
  });

  it("skips an optional argument that holds commands and symbols", () => {
    expect(scanLatex("\\section[Short \\& \\LaTeX{} sweet]{Long}").sections.map((s) => s.title)).toEqual(["Long"]);
  });
});

describe("scanLatex, macros", () => {
  it("records the forms of \\newcommand with their argument count and body", () => {
    const doc = scanLatex("\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand\\N{\\mathbb{N}}\n\\renewcommand*{\\vec}[1]{\\mathbf{#1}}");

    expect(doc.macros).toEqual([
      { name: "\\R", argCount: 0, optionalFirst: false, body: "\\mathbb{R}" },
      { name: "\\N", argCount: 0, optionalFirst: false, body: "\\mathbb{N}" },
      { name: "\\vec", argCount: 1, optionalFirst: false, body: "\\mathbf{#1}" },
    ]);
  });

  it("keeps no body for a macro with an optional-argument default or a long body", () => {
    const doc = scanLatex(`\\newcommand{\\a}[2][x]{#1#2}\n\\newcommand{\\b}{${"y".repeat(400)}}`);

    expect(doc.macros).toEqual([
      { name: "\\a", argCount: 2, optionalFirst: true, body: null },
      { name: "\\b", argCount: 0, optionalFirst: false, body: null },
    ]);
  });

  it("turns \\DeclareMathOperator into an operator name", () => {
    const doc = scanLatex("\\DeclareMathOperator{\\Tr}{Tr}\n\\DeclareMathOperator*{\\argmax}{arg\\,max}");

    expect(doc.macros).toEqual([
      { name: "\\Tr", argCount: 0, optionalFirst: false, body: "\\operatorname{Tr}" },
      { name: "\\argmax", argCount: 0, optionalFirst: false, body: "\\operatorname*{arg\\,max}" },
    ]);
  });

  it("records the name of an xparse command, with or without braces", () => {
    const doc = scanLatex("\\NewDocumentCommand{\\bf}{m}{x} \\NewDocumentCommand\\bg{m}{y}");

    expect(doc.macros.map((m) => m.name)).toEqual(["\\bf", "\\bg"]);
  });

  it("records the name of a \\def", () => {
    expect(scanLatex("\\def\\foo#1#2{a}\n\\gdef \\bar{b}").macros.map((m) => m.name)).toEqual(["\\foo", "\\bar"]);
  });
});

describe("scanLatex, styled text", () => {
  it("records the argument range of each style command", () => {
    const text = "\\textbf{b} \\textit{i} \\emph{e} \\underline{u} \\texttt{m}";
    const doc = scanLatex(text);

    expect(doc.styled.map((s) => [s.style, cut(text, s.range)])).toEqual([
      ["bold", "b"], ["italic", "i"], ["italic", "e"], ["underline", "u"], ["mono", "m"],
    ]);
  });

  it("records nothing for an empty argument", () => {
    expect(scanLatex("\\textbf{} \\emph{}").styled).toEqual([]);
  });
});

describe("scanLatex, math", () => {
  it.each([
    ["$a+b$", false],
    ["$$a+b$$", true],
    ["\\(a+b\\)", false],
    ["\\[a+b\\]", true],
  ])("finds %s", (math, display) => {
    const text = `before ${math} after`;
    const doc = scanLatex(text);

    expect(doc.math.map((m) => [cut(text, m.range), m.display, m.environment])).toEqual([[math, display, null]]);
  });

  it.each(["equation", "equation*", "align", "align*", "gather", "multline", "alignat"])(
    "finds the %s environment as one display formula",
    (name) => {
      const text = `x\n\\begin{${name}}\na &= b \\label{eq} \\\\\nc &= $d$\n\\end{${name}}\ny $z$`;
      const doc = scanLatex(text);

      expect(doc.math.map((m) => [m.environment, m.display])).toEqual([[name, true], [null, false]]);
      expect(cut(text, doc.math[0].range)).toBe(text.slice(text.indexOf("\\begin"), text.indexOf("\ny")));
    },
  );

  it("does not take an escaped dollar sign for a delimiter", () => {
    expect(scanLatex("R\\$ 50 and US\\$ 10").math).toEqual([]);
  });

  it("reads through text inside math that holds its own dollar signs", () => {
    const text = "$a \\text{ if $b$ holds} + c$ and $d$";

    expect(scanLatex(text).math.map((m) => cut(text, m.range))).toEqual([
      "$a \\text{ if $b$ holds} + c$",
      "$d$",
    ]);
  });

  it("abandons math that reaches a blank line", () => {
    const text = "a $ unclosed\n\nnext $x$ and \\[ y\n\n z \\]";

    expect(scanLatex(text).math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
  });

  it("does not mistake a line break with a length for display math", () => {
    const text = "a \\\\[2pt] b \\\\ [x] c";

    expect(scanLatex(text).math).toEqual([]);
    expect(scanLatex(text).problems).toEqual([]);
  });

  it("reads adjacent inline formulas separately", () => {
    const text = "$a$$b$";

    expect(scanLatex(text).math.map((m) => cut(text, m.range))).toEqual(["$a$", "$b$"]);
  });

  it("leaves an unclosed formula out", () => {
    expect(scanLatex("a $ b").math).toEqual([]);
  });
});

describe("scanLatex, whole documents", () => {
  it("returns an empty structure for an empty document", () => {
    expect(scanLatex("")).toEqual(emptyLatexDoc());
  });

  it("finds no problem and no section in the New LaTeX skeleton", () => {
    const doc = scanLatex(LATEX_SKELETON);

    expect(doc.problems).toEqual([]);
    expect(doc.sections).toEqual([]);
    expect(doc.environments.map((e) => e.name)).toEqual(["document"]);
  });

  it("finds no problem and no phantom section in a preamble full of low-level code", () => {
    const doc = scanLatex(TEMPLATE_LIKE_PREAMBLE);

    expect(doc.problems).toEqual([]);
    expect(doc.sections.map((s) => s.title)).toEqual(["Introduction", "Background"]);
    expect(doc.environments.map((e) => e.name)).toEqual(["document", "titlepage"]);
  });
});

describe("latexOutline", () => {
  it("renumbers levels from the shallowest one the document uses", () => {
    const text = "\\subsection{A}\n\\paragraph{B}\n\\subsubsection{C}";

    expect(latexOutline(scanLatex(text))).toEqual([
      { level: 1, title: "A", from: 0 },
      { level: 3, title: "B", from: text.indexOf("\\paragraph") },
      { level: 2, title: "C", from: text.indexOf("\\subsubsection") },
    ]);
  });

  it("is empty for a document without sections", () => {
    expect(latexOutline(scanLatex("plain"))).toEqual([]);
  });
});

describe("scanLatex, rules that are easy to break", () => {
  it("needs the closing delimiter of \\verb on the same line", () => {
    const text = "\\verb|abc\nnext | line $x$";
    const doc = scanLatex(text);

    expect(doc.opaque).toEqual([]);
    expect(doc.math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
  });

  it.each(["\\label\\foo{x}", "\\label\\ {x}", "{\\label}{x}"])("reads no label in %s", (text) => {
    expect(scanLatex(text).labels).toEqual([]);
  });

  it("records no empty opaque range", () => {
    expect(scanLatex("\\url{}").opaque).toEqual([]);
    expect(scanLatex("\\begin{verbatim}\\end{verbatim}").opaque).toEqual([]);
    expect(scanLatex("\\verb||").opaque).toEqual([]);
  });

  it("reads an escaped brace inside an opaque argument as part of it", () => {
    const text = "\\url{a\\}b%c} \\label{x}";
    const doc = scanLatex(text);

    expect(doc.opaque.map((r) => cut(text, r))).toEqual(["a\\}b%c"]);
    expect(doc.labels.map((l) => l.name)).toEqual(["x"]);
    expect(doc.problems).toEqual([]);
  });

  it("gives up an opaque argument at a blank line", () => {
    const text = "\\url{a\n\nb} $x$";
    const doc = scanLatex(text);

    expect(doc.opaque).toEqual([]);
    expect(doc.math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
  });

  it("lists problems in document order", () => {
    expect(problems("\\begin{a}\ntext }\n")).toEqual([["unclosed-begin", "a"], ["unmatched-brace", "}"]]);
  });

  it("drops an optional argument when the group around it closes first", () => {
    expect(scanLatex("\\textbf{a \\cite[b} \\label{x}").labels.map((l) => l.name)).toEqual(["x"]);
  });

  it("closes an optional argument only at the bracket of its own depth", () => {
    const doc = scanLatex("\\section[a {b] \\label{x}} c]{T}");

    expect(doc.sections.map((s) => s.title)).toEqual(["T"]);
    expect(doc.labels).toEqual([]);
  });

  it("forgets a math environment that an outer \\end closes", () => {
    const text = "\\begin{a}\\begin{align}\\end{a} $x$";

    expect(scanLatex(text).math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
  });

  it("does not take a bracket after \\def for an optional argument", () => {
    expect(problems("\\def\\foo[#1]{\\end{itemize}}")).toEqual([]);
  });

  it("does not wait for a definition after a \\def that names nothing", () => {
    expect(problems("\\let\\mydef\\def\n\\begin{document}\nx\n\\end{document}")).toEqual([]);
  });

  it("lists sections in document order when one is recorded inside another's open title", () => {
    const text = "\\section{A\n\n\\section{B}\nx\n}\ny";

    expect(scanLatex(text).sections.map((s) => s.from)).toEqual([0, text.indexOf("\\section{B}")]);
  });

  it("collapses whitespace in a section title", () => {
    expect(scanLatex("\\section{A\n  B}").sections.map((s) => s.title)).toEqual(["A B"]);
  });

  it("closes math only with the delimiter that opened it", () => {
    const text = "\\[ a \\) b $ c \\] and $$ d $ e $$ and \\( f \\[ g \\)";

    expect(scanLatex(text).math.map((m) => cut(text, m.range))).toEqual([
      "\\[ a \\) b $ c \\]", "$$ d $ e $$", "\\( f \\[ g \\)",
    ]);
  });

  it("sees the blank line after a line that ends in a backslash", () => {
    const text = "a $ b \\\n\n$x$";

    expect(scanLatex(text).math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
  });

  it("gives up an opaque argument at a line of blanks", () => {
    const text = "\\url{a\n \t\nb} $x$";
    const doc = scanLatex(text);

    expect(doc.opaque).toEqual([]);
    expect(doc.math.map((m) => cut(text, m.range))).toEqual(["$x$"]);
  });

  it.each([
    ["\\lstinline|a % b { $|", "a % b { $"],
    ["\\lstinline!a % b!", "a % b"],
    ["\\lstinline[language=C]|a % b|", "a % b"],
    ["\\mintinline{python}|a % b|", "a % b"],
  ])("reads code delimited by a character in %s", (code, inner) => {
    const text = `${code} \\section{After}`;
    const doc = scanLatex(text);

    expect(doc.problems).toEqual([]);
    expect(doc.opaque.map((r) => cut(text, r))).toEqual([inner]);
    expect(doc.sections.map((s) => s.title)).toEqual(["After"]);
  });

  it("records no opaque range for empty delimited code", () => {
    expect(scanLatex("\\lstinline|| x").opaque).toEqual([]);
  });

  it("allows blanks between \\verb or \\lstinline and the delimiter", () => {
    expect(problems("\\verb |a{b| and \\lstinline |if (x) {| end")).toEqual([]);
  });

  it("does not take a closing brace or a percent sign for a code delimiter", () => {
    const text = "\\newcommand{\\code}{\\lstinline} \\newcommand{\\x}{y}\n\\section{After}";
    const doc = scanLatex(text);

    expect(doc.problems).toEqual([]);
    expect(doc.sections.map((s) => s.title)).toEqual(["After"]);
    expect(scanLatex("{\\lstinline% a %\n} \\label{x}").labels.map((l) => l.name)).toEqual(["x"]);
  });

  it("reads the starred forms of the reference commands", () => {
    expect(scanLatex("\\ref*{a} \\autoref*{b} \\cref*{c,d}").refs.map((r) => r.name)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps sections after a brace left open in an earlier paragraph", () => {
    expect(scanLatex("\\textbf{typing\n\n\\section{Still here}").sections.map((s) => s.title)).toEqual(["Still here"]);
  });

  it("takes a sectioning command inside a plain group for a section", () => {
    expect(scanLatex("{\\let\\clearpage\\relax \\chapter{Intro}}").sections.map((s) => s.title)).toEqual(["Intro"]);
  });

  it("takes a group that starts a line for a plain group, whatever ended the line before", () => {
    const text = "\\tableofcontents\n{\\let\\clearpage\\relax \\chapter{Intro}}\n\\begin{document}\n{\\small \\section{Refs}}";

    expect(scanLatex(text).sections.map((s) => s.title)).toEqual(["Intro", "Refs"]);
  });

  it("does not take a sectioning command inside an argument group of the same paragraph for a section", () => {
    expect(scanLatex("\\foo{\\section{A}} \\bar{x}{\\section{B}}").sections).toEqual([]);
  });

  it("takes a group that follows text for a plain group", () => {
    expect(scanLatex("\\foo text {\\section{A}}").sections.map((s) => s.title)).toEqual(["A"]);
  });

  it("keeps counting right after a group from an earlier paragraph closes", () => {
    expect(scanLatex("\\textbf{a\n\nb} \\section{X}").sections.map((s) => s.title)).toEqual(["X"]);
    expect(scanLatex("\\textbf{a\n\nb} \\foo{\\section{Y}}").sections).toEqual([]);
  });

  it("takes no section from the body of an xparse definition", () => {
    const text = "\\NewDocumentCommand{\\mysec}{m}{intro\n\n\\section{#1}}\n\\NewDocumentEnvironment{box}{m}{\\begin{quote}}{\\end{quote}}\n\\section{Real}";
    const doc = scanLatex(text);

    expect(doc.sections.map((s) => s.title)).toEqual(["Real"]);
    expect(doc.problems).toEqual([]);
  });

  it("takes no section whose title is a macro parameter, and keeps one with an escaped number sign", () => {
    expect(scanLatex("{\\section{#1}}").sections).toEqual([]);
    expect(scanLatex("\\section{C\\# basics}\n\\section{Issue \\#12}").sections.map((s) => s.title)).toEqual([
      "C\\# basics", "Issue \\#12",
    ]);
  });

  it("takes no section from a definition body that spans paragraphs, even with a fixed title", () => {
    expect(scanLatex("\\newcommand{\\front}{intro\n\n\\section{Fixed}}").sections).toEqual([]);
  });

  it.each([
    "\\NewDocumentCommand{\\be}{m}{\\begin{equation}}",
    "\\NewDocumentCommand\\be{}{\\begin{equation}}",
    "\\NewDocumentEnvironment{e}{m}{\\begin{a}}{\\end{b}}",
  ])("reads the bodies of %s as definitions", (text) => {
    expect(problems(text)).toEqual([]);
  });

  it("does not take a brace, a percent sign or a backslash for the delimiter of \\verb", () => {
    const first = scanLatex("\\newcommand{\\vb}{\\verb} \\newcommand{\\xx}{y}\n\\section{After}");

    expect(first.problems).toEqual([]);
    expect(first.sections.map((s) => s.title)).toEqual(["After"]);
    expect(problems("\\let\\vc\\verb \\newcommand{\\ab}{b}")).toEqual([]);
  });

  it("cuts a very long title", () => {
    expect(scanLatex(`\\section{${"word ".repeat(200)}}`).sections[0].title.length).toBeLessThanOrEqual(300);
  });

  it("protects the body of a \\def whose name is a symbol", () => {
    expect(problems("\\def\\\"#1{\\begin{x}}")).toEqual([]);
  });

  it("does not take a sectioning command inside a definition for a section, across paragraphs too", () => {
    expect(scanLatex("\\newcommand{\\mysec}[1]{intro\n\n\\section{#1}}").sections).toEqual([]);
  });

  it("records no styled range inside a definition", () => {
    expect(scanLatex("\\newcommand{\\strong}[1]{\\textbf{#1}} \\textbf{real}").styled).toHaveLength(1);
  });

  it.each(["Verbatim*", "BVerbatim", "luacode"])("ignores the content of %s", (name) => {
    expect(problems(`\\begin{${name}}\n} \\end{x} $\n\\end{${name}}`)).toEqual([]);
  });

  it("ignores a name argument longer than any real name", () => {
    expect(scanLatex(`\\label{${"x".repeat(600)}}`).labels).toEqual([]);
  });
});

describe("EMPTY_LATEX_DOC", () => {
  it("cannot be changed by a reader", () => {
    expect(() => (EMPTY_LATEX_DOC.sections as unknown[]).push({})).toThrow();
    expect(() => { (EMPTY_LATEX_DOC as { documentclass: unknown }).documentclass = {}; }).toThrow();
  });
});
