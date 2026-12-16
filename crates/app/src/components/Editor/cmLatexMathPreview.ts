import type { Extension } from "@codemirror/state";
import { hoverTooltip } from "@codemirror/view";
import katex from "katex";
import "katex/dist/katex.min.css";
import { log } from "../../utils/logger";
import { latexDocOf } from "./cmLatexState";
import type { LatexDoc, LatexMath } from "./latexScan";

/** Formulas longer than this are not previewed. */
export const MAX_PREVIEW_SOURCE = 2000;
/** Macro bodies longer than this are not passed to KaTeX. */
export const MAX_PREVIEW_MACRO_BODY = 100;
/** Longest text a formula may expand into, estimated, for the document's
 * macros to be used. KaTeX typesets this much in a fraction of a second. */
export const MAX_PREVIEW_EXPANDED = 20000;
/** How deep macros that use other macros are followed. */
const MAX_MACRO_NESTING = 10;
/** Largest size, in em, a formula can ask for (`\rule{...}`, `\kern`). */
const MAX_PREVIEW_SIZE_EM = 50;
const HOVER_TIME_MS = 600;

export interface MathPreviewSource {
  source: string;
  display: boolean;
}

/** The math range that holds `pos`, or null. */
export function mathAt(latex: LatexDoc, pos: number): LatexMath | null {
  return latex.math.find((m) => pos >= m.range.from && pos < m.range.to) ?? null;
}

/** The environment KaTeX typesets `name` as, or null when only its content is
 * typeset. KaTeX knows `equation`, `align`, `gather` and `alignat`. */
function katexEnvironment(name: string): { begin: string; end: string } | null {
  const star = name.endsWith("*") ? "*" : "";
  const base = star ? name.slice(0, -1) : name;
  switch (base) {
    case "math":
    case "displaymath":
      return null;
    case "multline":
      return { begin: `\\begin{gather${star}}`, end: `\\end{gather${star}}` };
    case "flalign":
      return { begin: `\\begin{align${star}}`, end: `\\end{align${star}}` };
    case "eqnarray":
      return { begin: "\\begin{array}{rcl}", end: "\\end{array}" };
    default:
      return { begin: `\\begin{${name}}`, end: `\\end{${name}}` };
  }
}

const BEGIN_WRAPPER = /^\\begin\s*\{[^{}]*\}/;
const END_WRAPPER = /\\end\s*\{[^{}]*\}$/;

/**
 * What KaTeX is given for a formula, from its own text (`formula`, delimiters
 * or `\begin`/`\end` included). Delimiters are removed. An environment is
 * rebuilt around its content under a name KaTeX knows (`multline` as `gather`,
 * `flalign` as `align`, `eqnarray` as an array), which also drops blanks
 * written inside the braces of its name; `math` and `displaymath` leave their
 * content. `\label{...}` is removed, since KaTeX prints it as an error.
 * Returns null for a formula that is empty, too long, or defines macros.
 */
export function mathPreviewSource(formula: string, environment: string | null): MathPreviewSource | null {
  if (formula.length > MAX_PREVIEW_SOURCE || DEFINES.test(formula)) return null;
  let source: string;
  let display: boolean;
  if (environment === null) {
    const width = formula.startsWith("$$") || formula.startsWith("\\") ? 2 : 1;
    source = formula.slice(width, formula.length - width);
    display = formula.startsWith("$$") || formula.startsWith("\\[");
  } else {
    const begin = BEGIN_WRAPPER.exec(formula);
    const end = END_WRAPPER.exec(formula);
    if (!begin || !end || begin[0].length > end.index) return null;
    const content = formula.slice(begin[0].length, end.index);
    const wrapper = katexEnvironment(environment);
    source = wrapper ? `${wrapper.begin}${content}${wrapper.end}` : content;
    display = !environment.startsWith("math");
    if (content.trim().length === 0) return null;
  }
  source = source.replace(/\\label\s*\{[^{}]*\}/g, "").trim();
  return source.length > 0 ? { source, display } : null;
}

const CONTROL_WORD = /\\[a-zA-Z@]+/g;
// KaTeX runs definitions written inside a formula, and a definition can copy
// its argument. Text that holds one is not typeset.
const DEFINES = /\\(?:def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand)(?![a-zA-Z@])/;

/**
 * Whether KaTeX can be given `macro` as a string. KaTeX reads the number of
 * arguments from the highest `#n` in the body, so a macro that does not use
 * its last argument would be typeset with the wrong arity. A macro that uses
 * an argument twice copies it at every expansion, which lets a short formula
 * grow without bound; those are left out, and what remains can only add its
 * own body where it is used.
 */
function isPreviewMacro(body: string, argCount: number): boolean {
  if (body.length > MAX_PREVIEW_MACRO_BODY || DEFINES.test(body)) return false;
  const seen = new Set<string>();
  let highest = 0;
  for (const parameter of body.matchAll(/#(\d)/g)) {
    if (seen.has(parameter[1])) return false;
    seen.add(parameter[1]);
    highest = Math.max(highest, Number(parameter[1]));
  }
  return highest === argCount;
}

/** The document's simple macros, in the form KaTeX takes them. */
export function katexMacros(latex: LatexDoc): Record<string, string> {
  const macros: Record<string, string> = {};
  for (const macro of latex.macros) {
    if (macro.body !== null && isPreviewMacro(macro.body, macro.argCount)) macros[macro.name] = macro.body;
  }
  return macros;
}

/**
 * An upper bound on the length of `source` once the macros in it are
 * expanded: its own length plus, for each use of a macro, the expanded length
 * of that macro's body. Infinity when a macro reaches itself or the nesting
 * is too deep. It holds because no macro in `macros` copies an argument.
 */
export function expandedLength(source: string, macros: Record<string, string>): number {
  const known = new Map<string, number>();
  const lengthOf = (text: string, depth: number): number => {
    let total = text.length;
    for (const [name] of text.matchAll(CONTROL_WORD)) {
      if (!Object.prototype.hasOwnProperty.call(macros, name)) continue;
      let length = known.get(name);
      if (length === undefined) {
        if (depth >= MAX_MACRO_NESTING) return Infinity;
        // Infinity while it is being measured: a macro that reaches itself.
        known.set(name, Infinity);
        length = lengthOf(macros[name], depth + 1);
        known.set(name, length);
      }
      total += length;
      if (total > MAX_PREVIEW_EXPANDED) return Infinity;
    }
    return total;
  };
  return lengthOf(source, 0);
}

/** The macros to typeset `source` with: the document's, unless the formula
 * would expand into more than the preview is willing to typeset. */
export function previewMacros(source: string, latex: LatexDoc): Record<string, string> {
  const macros = katexMacros(latex);
  return expandedLength(source, macros) <= MAX_PREVIEW_EXPANDED ? macros : {};
}

/**
 * The formula as HTML, or null when KaTeX cannot typeset it at all. A syntax
 * error in the formula is shown in KaTeX's error color. KaTeX also throws
 * plain errors from its own assertions (an environment name with a blank in
 * it, a formula nested too deep); those are caught here, because an exception
 * inside a tooltip takes down CodeMirror's tooltip plugin and every tooltip of
 * the editor with it, the completion popup included.
 */
export function renderMathPreview(source: string, display: boolean, macros: Record<string, string>): string | null {
  try {
    return katex.renderToString(source, {
      displayMode: display, throwOnError: false, strict: "ignore", trust: false, macros,
      maxSize: MAX_PREVIEW_SIZE_EM,
    });
  } catch (e) {
    log.debug("editor::latex", "math preview failed", { error: String(e) });
    return null;
  }
}

/** Shows the formula under the pointer, typeset, after the pointer rests on it. */
export function latexMathPreview(): Extension {
  return hoverTooltip(
    (view, pos) => {
      const latex = latexDocOf(view.state);
      const math = mathAt(latex, pos);
      if (!math || math.range.to - math.range.from > MAX_PREVIEW_SOURCE) return null;
      const preview = mathPreviewSource(view.state.doc.sliceString(math.range.from, math.range.to), math.environment);
      if (preview === null) return null;
      // Typeset before the tooltip exists: a failure then shows nothing.
      const html = renderMathPreview(preview.source, preview.display, previewMacros(preview.source, latex));
      if (html === null) return null;
      return {
        // Anchored at the hovered line, not at the start of the formula, which
        // can be scrolled out of view in a long environment.
        pos: Math.max(math.range.from, view.state.doc.lineAt(pos).from),
        end: math.range.to,
        above: true,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-latex-math-preview";
          dom.setAttribute("role", "tooltip");
          dom.setAttribute("aria-label", "Formula preview");
          // KaTeX output with `trust: false`: it escapes what it does not typeset.
          dom.innerHTML = html;
          return { dom };
        },
      };
    },
    // An edit closes the preview, which would otherwise keep the old formula.
    { hoverTime: HOVER_TIME_MS, hideOnChange: true },
  );
}
