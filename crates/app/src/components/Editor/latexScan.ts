/**
 * Structure of a LaTeX document, found in one linear pass over its text.
 *
 * Every LaTeX feature of the editor (folding, outline, completion, lint,
 * navigation, previews) reads a `LatexDoc`; none of them scans the text on its
 * own. The rules for what counts as a comment, as verbatim or as math are
 * shared with the tokenizer in `cmLatexLanguage.ts`: change both together.
 * See `docs/06-architecture.md` § LaTeX editor support.
 */

export interface Range {
  from: number;
  to: number;
}

export type LatexProblemKind =
  | "unclosed-begin"
  | "unmatched-end"
  | "unclosed-brace"
  | "unmatched-brace";

export interface LatexProblem {
  kind: LatexProblemKind;
  range: Range;
  /** Environment name, for the two environment problems. */
  name?: string;
}

export interface LatexEnvironment {
  name: string;
  /** `\begin{name}`. */
  begin: Range;
  /** `\end{name}`. */
  end: Range;
}

export interface LatexSection {
  /** 0 for `\part` down to 6 for `\subparagraph`. */
  level: number;
  title: string;
  /** Start of the sectioning command. */
  from: number;
  titleRange: Range;
  /** Start of the `\end` of the innermost environment the section sits in
   * (`document` not counted), or null when it sits in none. */
  containerEnd: number | null;
}

export interface LatexMacro {
  /** With its backslash. */
  name: string;
  /** Arguments in all, the optional one included. */
  argCount: number;
  /** The first argument is optional (`\newcommand{\x}[2][default]{...}`). */
  optionalFirst: boolean;
  /** Replacement text, when it is short and has no optional-argument default. */
  body: string | null;
}

export type LatexTextStyle = "bold" | "italic" | "underline" | "mono";

export interface LatexMath {
  /** Delimiters or `\begin`/`\end` included. */
  range: Range;
  display: boolean;
  /** Name of the math environment, or null for `$`, `$$`, `\(` and `\[`. */
  environment: string | null;
}

export interface LatexDoc {
  environments: LatexEnvironment[];
  problems: LatexProblem[];
  sections: LatexSection[];
  labels: { name: string; range: Range }[];
  /** Names given by a `label=` key in a bracket argument (listings, tcolorbox,
   * thmtools). TikZ uses the same key for node labels, so these only count as
   * defined for the reference check and are never reported as duplicates. */
  optionLabels: { name: string; range: Range }[];
  /** Labels can come from outside what the scan records: another file
   * (`\import`, `\externaldocument`, an `\input` without braces, the
   * `subfiles` class) or a macro whose body holds `\label`. */
  labelsFromElsewhere: boolean;
  refs: { name: string; range: Range }[];
  cites: { name: string; range: Range }[];
  bibitems: string[];
  inputs: { path: string; range: Range }[];
  macros: LatexMacro[];
  styled: { style: LatexTextStyle; range: Range }[];
  math: LatexMath[];
  /** Comments and verbatim content, sorted and disjoint. */
  opaque: Range[];
  documentclass: Range | null;
  beginDocument: Range | null;
  endDocument: Range | null;
}

export function emptyLatexDoc(): LatexDoc {
  return {
    environments: [], problems: [], sections: [], labels: [], optionLabels: [], refs: [], cites: [],
    bibitems: [], inputs: [], macros: [], styled: [], math: [], opaque: [],
    labelsFromElsewhere: false, documentclass: null, beginDocument: null, endDocument: null,
  };
}

/** What features read when a document is too large to scan. */
export const EMPTY_LATEX_DOC: LatexDoc = (() => {
  const doc = emptyLatexDoc();
  for (const value of Object.values(doc)) if (Array.isArray(value)) Object.freeze(value);
  return Object.freeze(doc);
})();

// ── Vocabulary shared with the tokenizer ────────────────────────────────

/** Environments whose content LaTeX does not interpret. */
export const VERBATIM_ENVIRONMENTS: ReadonlySet<string> = new Set([
  "verbatim", "verbatim*", "Verbatim", "Verbatim*", "BVerbatim", "LVerbatim", "lstlisting", "minted",
  "comment", "filecontents", "filecontents*", "luacode", "luacode*", "tcblisting",
]);

/** Commands that define an environment whose content is verbatim. The name is
 * their first brace argument; `\newminted{lang}` defines `langcode`, or the
 * name in its optional argument. */
export const VERBATIM_ENVIRONMENT_DEFINERS: ReadonlySet<string> = new Set([
  "lstnewenvironment", "DefineVerbatimEnvironment", "RecustomVerbatimEnvironment", "newtcblisting",
  "renewtcblisting", "newminted",
]);
/** How many such names a document can add. */
export const MAX_DEFINED_VERBATIM = 50;

/** Whether `name` can be made a verbatim environment by the document. */
export function isDefinableVerbatimName(name: string): boolean {
  return /^[a-zA-Z@]+\*?$/.test(name) && name !== "document";
}

/** The environments a definer makes from the name in its brace argument:
 * `\newminted{python}` makes `pythoncode` and `pythoncode*`. */
export function definedVerbatimNames(name: string, minted: boolean): string[] {
  return minted ? [`${name}code`, `${name}code*`] : [name];
}

/** Environments whose content is math. */
export const MATH_ENVIRONMENTS: ReadonlySet<string> = new Set(
  ["equation", "align", "gather", "multline", "alignat", "eqnarray", "displaymath", "math", "flalign"]
    .flatMap((name) => [name, `${name}*`]),
);

/** Commands whose first brace argument is not interpreted (`%` and `$` are text). */
export const OPAQUE_ARGUMENT_COMMANDS: ReadonlySet<string> = new Set([
  "url", "path", "nolinkurl", "href", "lstinline",
]);

/** Commands that hold text inside math; a `$` in their argument does not end the math. */
export const MATH_TEXT_COMMANDS: ReadonlySet<string> = new Set([
  "text", "textrm", "textbf", "textit", "textsf", "texttt", "textnormal", "emph", "mbox", "hbox",
  "intertext", "shortintertext", "tag",
]);

export const SECTION_LEVELS: ReadonlyMap<string, number> = new Map([
  ["part", 0], ["chapter", 1], ["section", 2], ["subsection", 3],
  ["subsubsection", 4], ["paragraph", 5], ["subparagraph", 6],
]);

export const REFERENCE_COMMANDS: ReadonlySet<string> = new Set([
  "ref", "eqref", "pageref", "autoref", "nameref", "vref", "cref", "Cref", "labelcref", "autopageref",
]);

export const CITATION_COMMANDS: ReadonlySet<string> = new Set([
  "cite", "citep", "citet", "citealp", "citealt", "citeauthor", "citeyear", "citeyearpar",
  "parencite", "textcite", "footcite", "autocite", "nocite", "fullcite", "Cite", "Parencite", "Textcite",
]);

export const INPUT_COMMANDS: ReadonlySet<string> = new Set(["input", "include", "subfile", "subfileinclude"]);

/** Commands that read another file in a form the scan does not record. */
const FOREIGN_FILE_COMMANDS: ReadonlySet<string> = new Set([
  "import", "subimport", "includefrom", "subincludefrom", "inputfrom", "subinputfrom", "externaldocument",
]);

const STYLE_COMMANDS: ReadonlyMap<string, LatexTextStyle> = new Map([
  ["textbf", "bold"], ["textit", "italic"], ["emph", "italic"], ["textsl", "italic"],
  ["underline", "underline"], ["texttt", "mono"],
]);

const MACRO_DEFINITION_COMMANDS: ReadonlySet<string> = new Set([
  "newcommand", "renewcommand", "providecommand", "DeclareRobustCommand", "DeclareMathOperator",
]);

const ENVIRONMENT_DEFINITION_COMMANDS: ReadonlySet<string> = new Set(["newenvironment", "renewenvironment"]);

/** xparse definers: a name, an argument specification, then one body (commands)
 * or two (environments). */
const XPARSE_COMMAND_DEFINERS: ReadonlySet<string> = new Set([
  "NewDocumentCommand", "RenewDocumentCommand", "ProvideDocumentCommand",
]);
const XPARSE_ENVIRONMENT_DEFINERS: ReadonlySet<string> = new Set(["NewDocumentEnvironment", "RenewDocumentEnvironment"]);

/** Longest macro body kept for previews, and longest opaque argument looked for. */
const MAX_MACRO_BODY = 300;
const MAX_OPAQUE_ARGUMENT = 2000;
/** Longest argument read as a name or a list of names, and longest title kept.
 * The bounds keep the scan linear when such arguments are nested in each other. */
const MAX_NAME_ARGUMENT = 500;
const MAX_TITLE = 300;

// ── Scanner ─────────────────────────────────────────────────────────────

/** A brace argument the scanner is waiting for, or has opened. */
type Capture =
  | { kind: "begin" | "end"; commandFrom: number }
  | { kind: "section"; level: number; commandFrom: number }
  | { kind: "label" | "ref" | "cite" | "bibitem" | "input" | "option-labels" }
  // The name of a verbatim environment being defined. `named`: the optional
  // argument of \newminted already gave it.
  | { kind: "verbatim-name"; minted: boolean; named: boolean; then: Capture | null }
  | { kind: "styled"; style: LatexTextStyle }
  | { kind: "math-text" }
  | { kind: "opaque"; then: Capture | null }
  // `bareName`: the argument is the name in a definition and may come as a
  // bare command (`\NewDocumentCommand\name{m}{...}`).
  | { kind: "skip"; then: Capture | null; bareName?: boolean }
  | { kind: "macro-name"; operator: boolean; star: boolean }
  | { kind: "macro-body"; name: string; operator: boolean; star: boolean; argCount: number; hasDefault: boolean }
  // `lenient` (after \def): text and commands before the group do not cancel it.
  | { kind: "definition"; then: Capture | null; lenient?: boolean };

interface OpenBrace {
  from: number;
  capture: Capture | null;
  /** The group is an argument: it follows a command or another argument. */
  argument: boolean;
  /** Number of the paragraph it was opened in. */
  paragraph: number;
}

interface OpenEnvironment {
  name: string;
  begin: Range;
  sections: LatexSection[];
  closed: boolean;
}

interface OpenMath {
  from: number;
  delimiter: "$" | "$$" | "\\(" | "\\[";
}

// A comment; a control word; a control symbol (or a lone trailing backslash);
// `$$` or `$`; a brace or bracket; a blank line.
const TOKEN = /%[^\n]*|\\[a-zA-Z@]+|\\[^a-zA-Z@\n]?|\$\$?|[{}[\]]|\n[ \t]*\n/g;

const ONLY_BLANKS = /^[ \t\n]*$/;
const DEFINED_NAME = /[ \t]*(\\(?:[a-zA-Z@]+|[^a-zA-Z@\s]))/y;
const ONLY_SPACES = /^[ \t]*$/;
// A `label` key in a bracket argument: `label=name` or `label={name}`.
const OPTION_LABEL = /(?:^|,)\s*label\s*=\s*(?:\{([^{}]*)\}|([^,]*))/g;
// After `\documentclass`, on its line: optional class options, then the `subfiles` class.
// No two runs of blanks next to each other: the pattern is tried once and
// must fail in one pass over a long run of blanks.
const SUBFILES_CLASS = /[ \t]*(?:\[[^\]\n]*\][ \t]*)?\{[ \t]*subfiles[ \t]*\}/y;
/** Open `[` remembered at a time. More nesting than this is not an option list. */
const MAX_OPEN_BRACKETS = 4;

function isDefinitionCapture(capture: Capture | null): boolean {
  return capture !== null && (capture.kind === "definition" || capture.kind === "macro-body");
}

/** `text.slice(from, to)` trimmed, with the range of what is left. */
function trimmed(text: string, from: number, to: number): { value: string; range: Range } {
  let a = from;
  let b = to;
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  return { value: text.slice(a, b), range: { from: a, to: b } };
}

/** `text.slice(from, to)` without the spaces and tabs at its ends, or null when
 * it is longer than a name can be. Line breaks are kept: a name holds none. */
function nameBetween(text: string, from: number, to: number): string | null {
  if (to - from > MAX_NAME_ARGUMENT) return null;
  let a = from;
  let b = to;
  while (a < b && (text[a] === " " || text[a] === "\t")) a++;
  while (b > a && (text[b - 1] === " " || text[b - 1] === "\t")) b--;
  return text.slice(a, b);
}

/** The comma-separated names in `text.slice(from, to)`, each with its range. */
function splitNames(text: string, from: number, to: number): { name: string; range: Range }[] {
  const names: { name: string; range: Range }[] = [];
  let start = from;
  for (let i = from; i <= to; i++) {
    if (i === to || text[i] === ",") {
      const part = trimmed(text, start, i);
      if (part.value.length > 0) names.push({ name: part.value, range: part.range });
      start = i + 1;
    }
  }
  return names;
}

/** End of the balanced group that opens at `open` (a `{`), exclusive of the
 * closing brace, or -1 when it does not close within the paragraph. */
function opaqueGroupEnd(text: string, open: number): number {
  const limit = Math.min(text.length, open + MAX_OPAQUE_ARGUMENT);
  let depth = 1;
  for (let i = open + 1; i < limit; i++) {
    const ch = text[i];
    if (ch === "\\") i++;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    } else if (ch === "\n") {
      // A blank line ends the paragraph, and the argument with it.
      let next = i + 1;
      while (text[next] === " " || text[next] === "\t") next++;
      if (text[next] === "\n") return -1;
    }
  }
  return -1;
}

/** Position of the `]` that closes the bracket argument whose content starts
 * at `from`, or -1 when it does not close before `end` or within the paragraph. */
function bracketArgumentEnd(text: string, from: number, end: number): number {
  const limit = Math.min(end, from + MAX_OPAQUE_ARGUMENT);
  let depth = 1;
  for (let i = from; i < limit; i++) {
    const ch = text[i];
    if (ch === "\\") i++;
    else if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) return i;
    } else if (ch === "\n") {
      let next = i + 1;
      while (text[next] === " " || text[next] === "\t") next++;
      if (text[next] === "\n") return -1;
    }
  }
  return -1;
}

/** Position of `delimiter` in the rest of the line that starts at `from`, or -1. */
function delimiterOnLine(text: string, delimiter: string, from: number): number {
  const window = text.slice(from, from + MAX_OPAQUE_ARGUMENT);
  const at = window.indexOf(delimiter);
  const lineEnd = window.indexOf("\n");
  return at < 0 || (lineEnd >= 0 && at > lineEnd) ? -1 : from + at;
}

export function scanLatex(text: string): LatexDoc {
  const doc = emptyLatexDoc();
  const braces: OpenBrace[] = [];
  const environments: OpenEnvironment[] = [];
  let pending: Capture | null = null;
  // Depth of `braces` at which an optional `[...]` argument of the pending
  // command was opened, or -1.
  let optionalAt = -1;
  let optionalFrom = -1;
  let math: OpenMath | null = null;
  let mathEnvironment: { from: number; name: string; open: OpenEnvironment } | null = null;
  // Open brace groups that hold text inside math, and ones that hold a definition.
  let mathTextDepth = 0;
  let definitionDepth = 0;
  let lastEnd = 0;
  // How many environments of each name are open, so that an \end with no
  // \begin is recognized without walking the stack.
  const openCounts = new Map<string, number>();
  // Paragraph counter, and the open argument groups that began in the current
  // paragraph. A sectioning command inside one of those is an argument
  // (`\titleformat{\section}`), not a section. Groups from earlier paragraphs
  // do not count: an argument cannot span a paragraph, so such a group is
  // either a plain long group or a brace left open while typing.
  let paragraph = 0;
  let argumentBraces = 0;
  let lastKind: "word" | "close" | "other" = "other";
  // Verbatim environments the document defined so far.
  const definedVerbatim = new Set<string>();
  // Where the content of the last few `[` not yet closed starts, innermost
  // last. A `]` reads the content of the one it closes, so `[name={a[i]},
  // label=x]` is read whole and a stray `[` before it does no harm. Bounded
  // in length, which bounds how often a character is read.
  const openBrackets: number[] = [];

  const defineVerbatim = (name: string) => {
    if (definedVerbatim.size < MAX_DEFINED_VERBATIM && isDefinableVerbatimName(name)) definedVerbatim.add(name);
  };

  const recordOptionLabels = (from: number, to: number) => {
    const content = text.slice(from, to);
    if (!content.includes("label")) return;
    OPTION_LABEL.lastIndex = 0;
    let found: RegExpExecArray | null;
    while ((found = OPTION_LABEL.exec(content)) !== null) {
      const raw = found[1] ?? found[2];
      const start = from + found.index + found[0].length - raw.length - (found[1] !== undefined ? 1 : 0);
      const { value, range } = trimmed(text, start, start + raw.length);
      if (value.length > 0 && value.length <= MAX_NAME_ARGUMENT) doc.optionLabels.push({ name: value, range });
    }
  };

  // Read through a function: assignments inside the closures below are
  // invisible to the compiler's narrowing of `pending`.
  const waiting = (): Capture | null => pending;

  const isLenient = () => pending !== null && pending.kind === "definition" && pending.lenient === true;

  const cancelPending = (force = false) => {
    if (!force && isLenient()) return;
    pending = null;
    optionalAt = -1;
  };

  const closeMath = (to: number) => {
    if (!math) return;
    doc.math.push({ range: { from: math.from, to }, display: math.delimiter === "$$" || math.delimiter === "\\[", environment: null });
    math = null;
  };

  const popEnvironment = (): OpenEnvironment => {
    const open = environments.pop()!;
    open.closed = true;
    openCounts.set(open.name, (openCounts.get(open.name) ?? 1) - 1);
    return open;
  };

  const closeEnvironment = (name: string, end: Range) => {
    if (!openCounts.get(name)) {
      doc.problems.push({ kind: "unmatched-end", range: end, name });
      return;
    }
    while (environments[environments.length - 1].name !== name) {
      const inner = popEnvironment();
      doc.problems.push({ kind: "unclosed-begin", range: inner.begin, name: inner.name });
    }
    const open = popEnvironment();
    doc.environments.push({ name, begin: open.begin, end });
    for (const section of open.sections) section.containerEnd = end.from;
    if (mathEnvironment && mathEnvironment.open === open) {
      doc.math.push({ range: { from: mathEnvironment.from, to: end.to }, display: true, environment: name });
    }
    // Also when an outer \end closed the math environment along the way.
    if (mathEnvironment && mathEnvironment.open.closed) mathEnvironment = null;
  };

  /** End of the code of \lstinline or \mintinline when a character delimits
   * it (`\lstinline|x|`), or -1 when it is in braces or not there. */
  const delimitedInlineCodeEnd = (word: string, start: number): number => {
    let pos = start;
    while (text[pos] === " " || text[pos] === "\t") pos++;
    if (text[pos] === "[") {
      const close = delimiterOnLine(text, "]", pos + 1);
      if (close < 0) return -1;
      pos = close + 1;
    }
    if (word === "mintinline") {
      const close = text[pos] === "{" ? delimiterOnLine(text, "}", pos + 1) : -1;
      if (close < 0) return -1;
      pos = close + 1;
    }
    while (text[pos] === " " || text[pos] === "\t") pos++;
    const delimiter = text[pos];
    // Not a brace (the code is then a brace argument), nor a character that
    // ends the group or the line the command sits in.
    if (delimiter === undefined || /[\sa-zA-Z{}%\\]/.test(delimiter)) return -1;
    const close = delimiterOnLine(text, delimiter, pos + 1);
    if (close < 0) return -1;
    if (close > pos + 1) doc.opaque.push({ from: pos + 1, to: close });
    return close + 1;
  };

  /** Handles the argument that just closed. Returns the position to resume
   * scanning from when the scanner has to jump, or "stop" to end the scan. */
  const finishCapture = (capture: Capture, inner: Range, closeEnd: number): number | "stop" | null => {
    const isName = capture.kind !== "section" && capture.kind !== "styled" && capture.kind !== "macro-body" &&
      capture.kind !== "skip" && capture.kind !== "definition" && capture.kind !== "opaque" && capture.kind !== "math-text" &&
      capture.kind !== "option-labels";
    if (isName && inner.to - inner.from > MAX_NAME_ARGUMENT) return null;
    switch (capture.kind) {
      case "begin": {
        const name = text.slice(inner.from, inner.to).trim();
        const begin = { from: capture.commandFrom, to: closeEnd };
        if (name === "document" && !doc.beginDocument) doc.beginDocument = begin;
        if (VERBATIM_ENVIRONMENTS.has(name) || definedVerbatim.has(name)) {
          const closer = `\\end{${name}}`;
          const at = text.indexOf(closer, closeEnd);
          // Its options (`[caption=..., label=...]`), often one to a line.
          if (text[closeEnd] === "[") {
            const close = bracketArgumentEnd(text, closeEnd + 1, at < 0 ? text.length : at);
            if (close >= 0) recordOptionLabels(closeEnd + 1, close);
          }
          if (at < 0) {
            doc.problems.push({ kind: "unclosed-begin", range: begin, name });
            if (closeEnd < text.length) doc.opaque.push({ from: closeEnd, to: text.length });
            return "stop";
          }
          if (at > closeEnd) doc.opaque.push({ from: closeEnd, to: at });
          doc.environments.push({ name, begin, end: { from: at, to: at + closer.length } });
          return at + closer.length;
        }
        const open: OpenEnvironment = { name, begin, sections: [], closed: false };
        environments.push(open);
        openCounts.set(name, (openCounts.get(name) ?? 0) + 1);
        if (MATH_ENVIRONMENTS.has(name) && !mathEnvironment && !math) {
          mathEnvironment = { from: capture.commandFrom, name, open };
        }
        return null;
      }
      case "end": {
        const name = text.slice(inner.from, inner.to).trim();
        const end = { from: capture.commandFrom, to: closeEnd };
        closeEnvironment(name, end);
        if (name === "document") {
          doc.endDocument = end;
          // TeX reads nothing after \end{document}.
          if (closeEnd < text.length) doc.opaque.push({ from: closeEnd, to: text.length });
          // Unless this one sits in an example the scan took for the document's
          // own end: the labels after it are then real, and unread.
          if (text.indexOf("\\label", closeEnd) >= 0) doc.labelsFromElsewhere = true;
          return "stop";
        }
        return null;
      }
      case "section": {
        const title = text.slice(inner.from, Math.min(inner.to, inner.from + MAX_TITLE)).replace(/\s+/g, " ").trim();
        // A title that holds a macro parameter (`#1`, not an escaped `\#`)
        // belongs to a definition.
        if (/(?:^|[^\\])#\d/.test(title)) return null;
        const section: LatexSection = {
          level: capture.level, title, from: capture.commandFrom, titleRange: inner, containerEnd: null,
        };
        doc.sections.push(section);
        const container = environments.length > 0 ? environments[environments.length - 1] : null;
        if (container && container.name !== "document") container.sections.push(section);
        return null;
      }
      case "label": {
        const { value, range } = trimmed(text, inner.from, inner.to);
        if (value.length > 0 && !value.includes("#")) doc.labels.push({ name: value, range });
        return null;
      }
      case "ref":
      case "cite": {
        const target = capture.kind === "ref" ? doc.refs : doc.cites;
        for (const entry of splitNames(text, inner.from, inner.to)) {
          if (!entry.name.includes("#")) target.push(entry);
        }
        return null;
      }
      case "bibitem": {
        const { value } = trimmed(text, inner.from, inner.to);
        if (value.length > 0) doc.bibitems.push(value);
        return null;
      }
      case "input": {
        const { value, range } = trimmed(text, inner.from, inner.to);
        if (value.length > 0) doc.inputs.push({ path: value, range });
        return null;
      }
      case "option-labels":
        // \lstset{caption=..., label=...}
        if (inner.to - inner.from <= MAX_OPAQUE_ARGUMENT) recordOptionLabels(inner.from, inner.to);
        return null;
      case "verbatim-name": {
        const name = nameBetween(text, inner.from, inner.to);
        if (!capture.named && name !== null) for (const defined of definedVerbatimNames(name, capture.minted)) defineVerbatim(defined);
        pending = capture.then;
        return null;
      }
      case "styled":
        // Not inside a definition, where the argument is `#1` and the like.
        if (inner.to > inner.from && definitionDepth === 0) doc.styled.push({ style: capture.style, range: inner });
        return null;
      case "macro-name": {
        const name = text.slice(inner.from, inner.to).trim();
        if (/^\\[a-zA-Z@]+$/.test(name)) {
          pending = { kind: "macro-body", name, operator: capture.operator, star: capture.star, argCount: 0, hasDefault: false };
        }
        return null;
      }
      case "macro-body": {
        const short = inner.to - inner.from <= MAX_MACRO_BODY && !capture.hasDefault;
        let body: string | null = short ? text.slice(inner.from, inner.to) : null;
        if (body !== null && capture.operator) body = `\\operatorname${capture.star ? "*" : ""}{${body}}`;
        doc.macros.push({ name: capture.name, argCount: capture.argCount, optionalFirst: capture.hasDefault, body });
        return null;
      }
      case "skip": {
        if (capture.bareName && inner.to - inner.from <= MAX_NAME_ARGUMENT) {
          const name = text.slice(inner.from, inner.to).trim();
          if (/^\\[a-zA-Z@]+$/.test(name)) doc.macros.push({ name, argCount: 0, optionalFirst: false, body: null });
        }
        pending = capture.then;
        return null;
      }
      case "definition":
      case "opaque":
        pending = capture.then;
        return null;
      case "math-text":
        return null;
    }
  };

  /** Arms the capture a control word asks for. Returns how many characters
   * after the word belong to it (a `*`). */
  const armFor = (word: string, from: number, to: number): number => {
    const starred = text[to] === "*";
    if (word === "begin" || word === "end") {
      if (definitionDepth === 0) pending = { kind: word, commandFrom: from };
      return 0;
    }
    const level = SECTION_LEVELS.get(word);
    if (level !== undefined) {
      if (argumentBraces === 0 && definitionDepth === 0) pending = { kind: "section", level, commandFrom: from };
      return starred ? 1 : 0;
    }
    if (word === "label") {
      // A label in a definition is made when the macro is used, under a name
      // the scan cannot know.
      if (definitionDepth > 0) doc.labelsFromElsewhere = true;
      pending = { kind: "label" };
    } else if (REFERENCE_COMMANDS.has(word)) {
      pending = { kind: "ref" };
      return starred ? 1 : 0;
    } else if (CITATION_COMMANDS.has(word)) {
      pending = { kind: "cite" };
      return starred ? 1 : 0;
    } else if (word === "bibitem") pending = { kind: "bibitem" };
    else if (INPUT_COMMANDS.has(word)) {
      pending = { kind: "input" };
      // `\input file`, the plain TeX form: the name is not in braces.
      let next = to;
      while (text[next] === " " || text[next] === "\t") next++;
      if (next < text.length && !/[{\n%\\]/.test(text[next])) doc.labelsFromElsewhere = true;
    } else if (FOREIGN_FILE_COMMANDS.has(word)) doc.labelsFromElsewhere = true;
    else if (VERBATIM_ENVIRONMENT_DEFINERS.has(word)) {
      if (definitionDepth === 0) {
        // \lstnewenvironment{name}[n][default]{start code}{end code}
        const then: Capture | null = word === "lstnewenvironment"
          ? { kind: "definition", then: { kind: "definition", then: null } }
          : null;
        pending = { kind: "verbatim-name", minted: word === "newminted", named: false, then };
      }
    } else if (math || mathEnvironment ? MATH_TEXT_COMMANDS.has(word) : false) pending = { kind: "math-text" };
    else if (STYLE_COMMANDS.has(word)) pending = { kind: "styled", style: STYLE_COMMANDS.get(word)! };
    else if (OPAQUE_ARGUMENT_COMMANDS.has(word)) {
      pending = { kind: "opaque", then: null };
    } else if (word === "mintinline") pending = { kind: "skip", then: { kind: "opaque", then: null } };
    else if (MACRO_DEFINITION_COMMANDS.has(word)) {
      pending = { kind: "macro-name", operator: word === "DeclareMathOperator", star: starred };
      return starred ? 1 : 0;
    } else if (ENVIRONMENT_DEFINITION_COMMANDS.has(word)) {
      pending = { kind: "skip", then: { kind: "definition", then: { kind: "definition", then: null } } };
      return starred ? 1 : 0;
    } else if (XPARSE_COMMAND_DEFINERS.has(word)) {
      pending = { kind: "skip", bareName: true, then: { kind: "skip", then: { kind: "definition", then: null } } };
    } else if (XPARSE_ENVIRONMENT_DEFINERS.has(word)) {
      pending = { kind: "skip", then: { kind: "skip", then: { kind: "definition", then: { kind: "definition", then: null } } } };
    } else if (word === "lstset") pending = { kind: "option-labels" };
    else if (word === "documentclass" && !doc.documentclass) {
      doc.documentclass = { from, to };
      // A subfile is built with the preamble, and the labels, of its main
      // file. Read ahead on the line, without a capture: the class options
      // stay ordinary text for the scan, as they are for the tokenizer.
      SUBFILES_CLASS.lastIndex = to;
      if (SUBFILES_CLASS.test(text)) doc.labelsFromElsewhere = true;
    }
    return 0;
  };

  TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  scan: while ((match = TOKEN.exec(text)) !== null) {
    const token = match[0];
    const from = match.index;
    let to = from + token.length;
    const first = token[0];

    const inOptional = pending !== null && optionalAt >= 0;

    // Text between two tokens ends the wait for an argument, unless it is blank
    // or part of an optional argument being skipped.
    if (pending && !inOptional && from > lastEnd && !ONLY_BLANKS.test(text.slice(lastEnd, from))) {
      cancelPending();
    }

    if (first === "%") {
      doc.opaque.push({ from, to });
    } else if (first === "\n") {
      // A blank line ends a paragraph: math cannot cross it, nor can an argument wait.
      math = null;
      cancelPending(true);
      paragraph++;
      argumentBraces = 0;
      openBrackets.length = 0;
      // Leave the second newline for the next match, so three newlines are two blank lines.
      to = from + token.length - 1;
    } else if (first === "{") {
      let capture: Capture | null = null;
      if (!inOptional) {
        capture = waiting();
        pending = null;
      }
      if (capture && capture.kind === "opaque") {
        const end = opaqueGroupEnd(text, from);
        if (end >= 0) {
          if (end > from + 1) doc.opaque.push({ from: from + 1, to: end });
          pending = capture.then;
          to = end + 1;
          TOKEN.lastIndex = to;
          lastEnd = to;
          lastKind = "close";
          continue;
        }
        capture = null;
      }
      // A group right after a command or another group, on the same line, is
      // an argument. One that starts a new line is taken for a plain group.
      const argument = capture !== null || (lastKind !== "other" && ONLY_SPACES.test(text.slice(lastEnd, from)));
      if (argument) argumentBraces++;
      braces.push({ from, capture, argument, paragraph });
      if (capture?.kind === "math-text") mathTextDepth++;
      if (isDefinitionCapture(capture)) definitionDepth++;
    } else if (first === "}") {
      const open = braces.pop();
      if (!open) {
        doc.problems.push({ kind: "unmatched-brace", range: { from, to } });
      } else {
        if (open.argument && open.paragraph === paragraph) argumentBraces--;
        // A closing brace ends the wait for an argument: `{\textbf}{x}` styles
        // nothing. So does the end of the group that held an optional argument.
        if (!inOptional || optionalAt > braces.length) cancelPending(true);
        if (open.capture) {
          if (open.capture.kind === "math-text") mathTextDepth--;
          if (isDefinitionCapture(open.capture)) definitionDepth--;
          const resume = finishCapture(open.capture, { from: open.from + 1, to: from }, to);
          if (resume === "stop") {
            lastEnd = to;
            break scan;
          }
          if (resume !== null) to = resume;
        }
      }
    } else if (first === "[") {
      if (openBrackets.length === MAX_OPEN_BRACKETS) openBrackets.shift();
      openBrackets.push(to);
      if (pending && !inOptional && !isLenient()) {
        optionalAt = braces.length;
        optionalFrom = to;
      }
    } else if (first === "]") {
      const opened = openBrackets.pop();
      if (opened !== undefined) recordOptionLabels(opened, from);
      if (inOptional && optionalAt === braces.length) {
        const capture = waiting();
        if (capture && capture.kind === "verbatim-name" && capture.minted) {
          // \newminted[name]{language}{options}
          const name = nameBetween(text, optionalFrom, from);
          if (name !== null) defineVerbatim(name);
          capture.named = true;
        }
        if (capture && capture.kind === "macro-body") {
          const content = text.slice(optionalFrom, from).trim();
          if (/^\d$/.test(content) && capture.argCount === 0 && !capture.hasDefault) capture.argCount = Number(content);
          else capture.hasDefault = true;
        }
        optionalAt = -1;
      }
    } else if (inOptional) {
      // Commands, math and symbols inside an optional argument are skipped.
    } else if (first === "$") {
      if (mathTextDepth > 0 || mathEnvironment) {
        // Inside \text{} within math, or inside a math environment, a `$` does not delimit math of its own.
      } else if (token === "$$") {
        if (!math) math = { from, delimiter: "$$" };
        else if (math.delimiter === "$$") closeMath(to);
        else if (math.delimiter === "$") {
          // `$a$$b$`: the first `$` closes, the second opens.
          closeMath(from + 1);
          math = { from: from + 1, delimiter: "$" };
        }
      } else if (!math) {
        math = { from, delimiter: "$" };
      } else if (math.delimiter === "$") closeMath(to);
    } else if (token.length > 1 && /[a-zA-Z@]/.test(token[1])) {
      const word = token.slice(1);
      if (word === "verb") {
        let open = text[to] === "*" ? to + 1 : to;
        while (text[open] === " " || text[open] === "\t") open++;
        const delimiter = text[open];
        // Never a brace, a bracket, a percent sign or a backslash: `{\verb}`
        // and `\let\v\verb` are not uses of \verb.
        const close = delimiter === undefined || /[\sa-zA-Z{}[\]%\\]/.test(delimiter) ? -1 : delimiterOnLine(text, delimiter, open + 1);
        if (close >= 0) {
          if (close > open + 1) doc.opaque.push({ from: open + 1, to: close });
          to = close + 1;
        }
        cancelPending();
      } else if (word === "lstinline" || word === "mintinline") {
        cancelPending();
        const end = delimitedInlineCodeEnd(word, to);
        if (end >= 0) to = end;
        else to += armFor(word, from, to);
      } else if (pending && pending.kind === "macro-name") {
        // \newcommand\name{...}: the name comes without braces.
        pending = { kind: "macro-body", name: token, operator: pending.operator, star: pending.star, argCount: 0, hasDefault: false };
      } else if (pending && pending.kind === "skip" && pending.bareName && !inOptional) {
        doc.macros.push({ name: token, argCount: 0, optionalFirst: false, body: null });
        pending = pending.then;
      } else if (word === "def" || word === "gdef" || word === "edef" || word === "xdef") {
        cancelPending(true);
        DEFINED_NAME.lastIndex = to;
        const name = DEFINED_NAME.exec(text);
        if (name) {
          doc.macros.push({ name: name[1], argCount: 0, optionalFirst: false, body: null });
          to = DEFINED_NAME.lastIndex;
          // What follows, up to the body, is a parameter text such as `#1#2`.
          pending = { kind: "definition", then: null, lenient: true };
        }
      } else if (!isLenient()) {
        cancelPending();
        to += armFor(word, from, to);
      }
    } else if (first === "\\") {
      cancelPending();
      if (mathTextDepth === 0 && !mathEnvironment) {
        if (token === "\\(" || token === "\\[") {
          if (!math) math = { from, delimiter: token };
        } else if ((token === "\\)" && math?.delimiter === "\\(") || (token === "\\]" && math?.delimiter === "\\[")) {
          closeMath(to);
        }
      }
    }
    if (to !== from + token.length) TOKEN.lastIndex = to;
    lastEnd = to;
    lastKind = first === "}" || first === "]" ? "close"
      : first === "\\" && token.length > 1 && /[a-zA-Z@]/.test(token[1]) ? "word"
      : "other";
  }

  for (let i = environments.length - 1; i >= 0; i--) {
    doc.problems.push({ kind: "unclosed-begin", range: environments[i].begin, name: environments[i].name });
  }
  for (const open of braces) {
    doc.problems.push({ kind: "unclosed-brace", range: { from: open.from, to: open.from + 1 } });
  }
  // Items are recorded when their argument closes, so an inner one can come
  // before the one around it. Readers search these lists by position.
  doc.problems.sort((a, b) => a.range.from - b.range.from);
  doc.environments.sort((a, b) => a.begin.from - b.begin.from);
  doc.sections.sort((a, b) => a.from - b.from);
  return doc;
}

export interface LatexOutlineEntry {
  /** 1 for the shallowest sectioning level the document uses. */
  level: number;
  title: string;
  from: number;
}

/** The sections as an outline, with levels renumbered from 1. */
export function latexOutline(doc: LatexDoc): LatexOutlineEntry[] {
  if (doc.sections.length === 0) return [];
  const shallowest = doc.sections.reduce((least, s) => Math.min(least, s.level), Infinity);
  return doc.sections.map((s) => ({ level: s.level - shallowest + 1, title: s.title, from: s.from }));
}

/** Whether `pos` is inside a comment or verbatim content. */
export function isOpaqueAt(doc: LatexDoc, pos: number): boolean {
  let low = 0;
  let high = doc.opaque.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const range = doc.opaque[mid];
    if (pos < range.from) high = mid - 1;
    else if (pos >= range.to) low = mid + 1;
    else return true;
  }
  return false;
}

/**
 * Whether a cursor at `pos` is in a comment or in verbatim content. The end of
 * a range counts when it is not the start of the line: a cursor at the end of
 * a comment is still typing into the comment.
 */
export function isCursorInOpaque(doc: LatexDoc, pos: number, lineStart: number): boolean {
  return isOpaqueAt(doc, pos) || (pos > lineStart && isOpaqueAt(doc, pos - 1));
}
