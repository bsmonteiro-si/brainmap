import { linter, type Diagnostic } from "@codemirror/lint";
import type { Extension } from "@codemirror/state";
import { latexDocOf } from "./cmLatexState";
import type { LatexDoc, LatexProblem } from "./latexScan";

/** More than this many marks help nobody, and each one costs a decoration. */
export const MAX_LATEX_DIAGNOSTICS = 100;

/** Labels that packages make themselves (`lastpage`, `totpages`). */
const PACKAGE_LABELS: readonly string[] = ["LastPage", "TotPages"];

function problemMessage(problem: LatexProblem): string {
  switch (problem.kind) {
    case "unclosed-begin":
      return `\\begin{${problem.name}} has no matching \\end{${problem.name}}`;
    case "unmatched-end":
      return `\\end{${problem.name}} has no matching \\begin{${problem.name}}`;
    case "unclosed-brace":
      return "This brace is never closed";
    case "unmatched-brace":
      return "This brace closes nothing";
  }
}

/**
 * The structural problems of a document as editor diagnostics: unmatched
 * environments and braces (errors), a label defined more than once and a
 * reference to a label that does not exist (warnings).
 *
 * References are checked only in a self-contained document: one that has
 * `\documentclass`, reads no other file, and defines no macro that makes
 * labels. Elsewhere the label may exist without being in this text. A name
 * given by a `label=` key counts as defined, and a reference built with a
 * command (`\ref{sec:\thesection}`) is not checked.
 */
export function latexDiagnostics(latex: LatexDoc): Diagnostic[] {
  const diagnostics: Diagnostic[] = latex.problems.map((problem) => ({
    from: problem.range.from, to: problem.range.to, severity: "error", message: problemMessage(problem), source: "LaTeX",
  }));

  const defined = new Set<string>();
  for (const label of latex.labels) {
    if (defined.has(label.name)) {
      diagnostics.push({
        from: label.range.from, to: label.range.to, severity: "warning",
        message: `The label "${label.name}" is already defined`, source: "LaTeX",
      });
    }
    defined.add(label.name);
  }

  const selfContained = latex.documentclass !== null && latex.inputs.length === 0 && !latex.labelsFromElsewhere;
  if (selfContained) {
    for (const label of latex.optionLabels) defined.add(label.name);
    for (const name of PACKAGE_LABELS) defined.add(name);
    for (const ref of latex.refs) {
      if (!defined.has(ref.name) && !ref.name.includes("\\")) {
        diagnostics.push({
          from: ref.range.from, to: ref.range.to, severity: "warning",
          message: `No \\label{${ref.name}} in this document`, source: "LaTeX",
        });
      }
    }
  }

  return diagnostics.sort((a, b) => a.from - b.from).slice(0, MAX_LATEX_DIAGNOSTICS);
}

/** Underlines structural problems after the user pauses typing. */
export function latexLint(): Extension {
  return linter((view) => latexDiagnostics(latexDocOf(view.state)), { delay: 400 });
}
