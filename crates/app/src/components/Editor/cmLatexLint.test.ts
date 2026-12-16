import { describe, it, expect } from "vitest";
import { latexDiagnostics, MAX_LATEX_DIAGNOSTICS } from "./cmLatexLint";
import { scanLatex } from "./latexScan";
import { TEMPLATE_LIKE_PREAMBLE } from "./latexFixtures";
import { LATEX_SKELETON } from "../../utils/latexSkeleton";

/** Diagnostics as `[severity, marked text, message]`. */
function diagnose(text: string) {
  return latexDiagnostics(scanLatex(text)).map((d) => [d.severity, text.slice(d.from, d.to), d.message]);
}

const ROOT = "\\documentclass{article}\n\\begin{document}\n";

describe("latexDiagnostics, structure", () => {
  it("marks a \\begin that is never closed, on the \\begin", () => {
    expect(diagnose("\\begin{itemize}\n\\item a")).toEqual([
      ["error", "\\begin{itemize}", "\\begin{itemize} has no matching \\end{itemize}"],
    ]);
  });

  it("marks an \\end that has no \\begin", () => {
    expect(diagnose("text\n\\end{center}")).toEqual([
      ["error", "\\end{center}", "\\end{center} has no matching \\begin{center}"],
    ]);
  });

  it("marks a brace that is never closed and one that closes nothing", () => {
    expect(diagnose("\\textbf{a")).toEqual([["error", "{", "This brace is never closed"]]);
    expect(diagnose("a } b")).toEqual([["error", "}", "This brace closes nothing"]]);
  });

  it("reports nothing for a well-formed document", () => {
    expect(diagnose(`${ROOT}\\section{A}\\label{a} see \\ref{a}\n\\end{document}`)).toEqual([]);
    expect(diagnose(LATEX_SKELETON)).toEqual([]);
    expect(diagnose(TEMPLATE_LIKE_PREAMBLE)).toEqual([]);
  });
});

describe("latexDiagnostics, labels and references", () => {
  it("warns on the later definitions of a label, not on the first", () => {
    const text = "\\label{a} x \\label{b} y \\label{a} z \\label{a}";

    expect(latexDiagnostics(scanLatex(text)).map((d) => [d.severity, d.from, d.message])).toEqual([
      ["warning", text.indexOf("a}", 20), 'The label "a" is already defined'],
      ["warning", text.lastIndexOf("a}"), 'The label "a" is already defined'],
    ]);
  });

  it("warns on a reference with no label in a self-contained document", () => {
    expect(diagnose(`${ROOT}\\label{a} \\ref{a} \\cref{a, b}\n\\end{document}`)).toEqual([
      ["warning", "b", "No \\label{b} in this document"],
    ]);
  });

  it("does not check references in a file without \\documentclass", () => {
    expect(diagnose("\\section{A} see \\ref{elsewhere}")).toEqual([]);
  });

  it.each(["\\input{sections/one}", "\\include{two}", "\\subfile{three}"])(
    "does not check references in a document that reads another file with %s",
    (command) => {
      expect(diagnose(`${ROOT}${command}\n\\ref{elsewhere}\n\\end{document}`)).toEqual([]);
    },
  );

  it.each([
    ["a subfile", "\\documentclass[../main.tex]{subfiles}\n\\begin{document}\n\\ref{sec:other}\n\\end{document}"],
    ["\\import", `${ROOT}\\import{sections/}{one} \\ref{sec:one}\n\\end{document}`],
    ["\\subimport", `${ROOT}\\subimport{sections/}{one} \\ref{sec:one}\n\\end{document}`],
    ["\\input without braces", `${ROOT}\\input sections/one\n\\ref{sec:one}\n\\end{document}`],
    ["\\externaldocument", `\\documentclass{article}\n\\usepackage{xr}\\externaldocument{other}\n\\begin{document}\n\\ref{other:sec}\n\\end{document}`],
    ["a macro that makes labels", `\\documentclass{article}\n\\newcommand{\\eqlabel}[1]{\\label{eq:#1}}\n\\begin{document}\n\\eqlabel{a} \\ref{eq:a}\n\\end{document}`],
  ])("does not check references in a document with %s", (_label, text) => {
    expect(diagnose(text)).toEqual([]);
  });

  it.each([
    ["a listing", "\\begin{lstlisting}[caption={C, D},label={lst:a}]\nint x;\n\\end{lstlisting}\n\\ref{lst:a}"],
    ["an included listing", "\\lstinputlisting[label=lst:a]{a.c} \\ref{lst:a}"],
    ["a theorem", "\\begin{theorem}[name=Foo, label=lst:a]\nText.\n\\end{theorem}\n\\cref{lst:a}"],
    ["a box", "\\begin{tcolorbox}[label = lst:a]\nText.\n\\end{tcolorbox}\n\\ref{lst:a}"],
  ])("takes a label= key of %s for a label, and still warns on other names", (_label, body) => {
    expect(diagnose(`${ROOT}${body} \\ref{typo}\n\\end{document}`)).toEqual([
      ["warning", "typo", "No \\label{typo} in this document"],
    ]);
  });

  it.each([
    ["listing options written one to a line", "\\begin{lstlisting}[caption={C},\n    label={lst:a}]\nint x;\n\\end{lstlisting}\n\\ref{lst:a}"],
    ["a bracket inside the options", "\\begin{theorem}[name={Array a[i]}, label=thm:a]\nT\n\\end{theorem}\n\\ref{thm:a}"],
    ["\\lstset", "\\lstset{caption=C,label=lst:b}\\lstinputlisting{a.c} \\ref{lst:b}"],
    ["the label of the lastpage package", "Page \\thepage\\ of \\pageref{LastPage}"],
  ])("does not warn with %s", (_label, body) => {
    expect(diagnose(`${ROOT}${body}\n\\end{document}`)).toEqual([]);
  });

  it("does not check references when a label follows an \\end{document} that sits in an example", () => {
    const text = `${ROOT}\\ref{sec:later}\n\\begin{example}\n\\end{document}\n\\end{example}\n\\section{Later}\\label{sec:later}\n\\end{document}`;

    expect(diagnose(text).filter((d) => d[0] === "warning")).toEqual([]);
  });

  it("does not report TikZ node labels, which use the same key, as duplicates", () => {
    const text = `${ROOT}\\node[circle,label=above:A] (a) {}; \\node[label=above:A] (b) {};\n\\end{document}`;

    expect(diagnose(text)).toEqual([]);
  });

  it("does not check a reference built with a command", () => {
    expect(diagnose(`${ROOT}\\section{A}\\label{sec:1} \\ref{sec:\\thesection}\n\\end{document}`)).toEqual([]);
  });

  it.each([
    ["\\lstnewenvironment", "\\lstnewenvironment{code}[1][]{\\lstset{language=C,#1}}{}", "code", "int main() { printf(\"%d\\n\", x); if (x) {"],
    ["\\DefineVerbatimEnvironment", "\\DefineVerbatimEnvironment{code}{Verbatim}{frame=single}", "code", "for x in {1..3}; do echo ${x}; done # 100% }"],
    ["\\newminted", "\\newminted{python}{}", "pythoncode", "d = {'a': 1"],
    ["\\newminted with a name", "\\newminted[py]{python}{}", "py", "d = {'a': 1"],
    ["\\newtcblisting", "\\newtcblisting{code}{listing only}", "code", "x } $"],
    ["tcblisting", "", "tcblisting", "\\textbf{x} }"],
  ])("reports no brace problem in the code of an environment made with %s", (_label, definition, name, code) => {
    const text = `\\documentclass{article}\n${definition}\n\\begin{document}\n\\begin{${name}}\n${code}\n\\end{${name}}\n\\end{document}`;

    expect(diagnose(text)).toEqual([]);
  });

  it("still warns on duplicate labels in a file that is not self-contained", () => {
    expect(diagnose("\\label{a}\\label{a}").map((d) => d[0])).toEqual(["warning"]);
  });
});

describe("latexDiagnostics, order and limit", () => {
  it("lists diagnostics in document order", () => {
    const text = `${ROOT}\\ref{x} } \\label{a}\\label{a}\n\\end{document}`;

    const positions = latexDiagnostics(scanLatex(text)).map((d) => d.from);

    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions).toHaveLength(3);
  });

  it("stops at the limit", () => {
    const text = "} ".repeat(MAX_LATEX_DIAGNOSTICS + 50);

    expect(latexDiagnostics(scanLatex(text))).toHaveLength(MAX_LATEX_DIAGNOSTICS);
  });

  it("gives every diagnostic a range inside the document", () => {
    const text = "\\begin{a}\n{\n}\n}\n\\end{b}\n\\label{x}\\label{x}";

    for (const d of latexDiagnostics(scanLatex(text))) {
      expect(d.from).toBeGreaterThanOrEqual(0);
      expect(d.to).toBeLessThanOrEqual(text.length);
      expect(d.to).toBeGreaterThan(d.from);
    }
  });
});
