/**
 * Syntax highlighting for LaTeX: a stream tokenizer.
 *
 * It follows the same rules as the scanner in `latexScan.ts` for what is a
 * comment, verbatim or math, and it never emits an error token: a construct it
 * does not know is plain text. The legacy `stex` mode is not used because it
 * marks valid LaTeX as errors (a period or an accented letter in math, among
 * others) and most code themes color those. Change this file and `latexScan.ts`
 * together. See `docs/06-architecture.md` § LaTeX editor support.
 */
import { StreamLanguage, type StreamParser, type StringStream } from "@codemirror/language";
import {
  CITATION_COMMANDS, INPUT_COMMANDS, MATH_ENVIRONMENTS, MATH_TEXT_COMMANDS, MAX_DEFINED_VERBATIM,
  OPAQUE_ARGUMENT_COMMANDS, REFERENCE_COMMANDS, SECTION_LEVELS, VERBATIM_ENVIRONMENTS,
  VERBATIM_ENVIRONMENT_DEFINERS, definedVerbatimNames, isDefinableVerbatimName,
} from "./latexScan";

/**
 * What the next brace argument of the command just read holds. `code` is the
 * argument of `\lstinline` and `\mintinline`: opaque, in braces or between two
 * copies of any other character. The three `verbatim-` values are the name of a
 * verbatim environment being defined: `-listing` is followed by two groups of
 * definition code, `-minted` names a language (the environment is `langcode`).
 */
type Expect =
  | "begin" | "end" | "name" | "name-then-code" | "opaque" | "code" | "verb" | "math-text"
  | "verbatim-name" | "verbatim-listing" | "verbatim-minted";

export interface LatexStreamState {
  /** Closing delimiter of the math we are in, or the environment name prefixed
   * with `env:`, or null in text. */
  math: string | null;
  /** Length of `environments` when the math environment was entered. */
  mathEnvironmentDepth: number;
  /** Names of the open environments, innermost last. Bounded in length. */
  environments: string[];
  /** Verbatim environments the document defined so far. Replaced, never
   * changed in place, so copies of the state can share it. */
  definedVerbatim: readonly string[];
  /** Literal `\end{name}` that closes the verbatim environment we are in. */
  verbatimEnd: string | null;
  /** After `\end{document}`. */
  ended: boolean;
  expect: Expect | null;
  /** Inside an optional `[...]` argument that comes before the expected braces. */
  inOptional: boolean;
  /** Inside the braces of a name argument: what kind. */
  nameOf: Expect | null;
  /** The name read inside those braces, acted on when they close. */
  name: string | null;
  /** Brace depth inside an opaque argument, and the characters read in it. */
  opaqueDepth: number;
  opaqueChars: number;
  /** Brace depth inside text within math (`\text{...}`). */
  mathTextDepth: number;
  /** Closing delimiter of a `\verb` or of delimited code whose content comes next. */
  verbDelimiter: string | null;
  /** Groups of a definition (`\newcommand`, `\newenvironment`, `\def`) still to
   * come, and the brace depth inside the one we are in. Within a definition,
   * `\begin` and `\end` do not change the state: they are a macro's text. */
  definitionGroups: number;
  definitionDepth: number;
  /** After `\def`: parameter text may come before the body. */
  definitionLenient: boolean;
  /** The definition command was the previous token, so a bare `\name` is its name. */
  definitionFresh: boolean;
}

const NAME_COMMANDS: ReadonlySet<string> = new Set([
  "label", "bibitem", "usepackage", "RequirePackage", "documentclass", "bibliography",
  "bibliographystyle", "includegraphics",
]);

const STARRED_COMMANDS: ReadonlySet<string> = new Set([
  ...SECTION_LEVELS.keys(), ...CITATION_COMMANDS, ...REFERENCE_COMMANDS, "newcommand", "renewcommand",
  "providecommand", "DeclareMathOperator", "newenvironment", "renewenvironment",
]);

/** Definition commands and how many brace groups they take. */
const DEFINITION_GROUPS: ReadonlyMap<string, number> = new Map([
  ["newcommand", 2], ["renewcommand", 2], ["providecommand", 2], ["DeclareRobustCommand", 2],
  ["DeclareMathOperator", 2], ["newenvironment", 3], ["renewenvironment", 3],
  ["NewDocumentCommand", 3], ["RenewDocumentCommand", 3], ["ProvideDocumentCommand", 3],
  ["NewDocumentEnvironment", 4], ["RenewDocumentEnvironment", 4],
]);

const DEF_PRIMITIVES: ReadonlySet<string> = new Set(["def", "gdef", "edef", "xdef"]);

const MAX_OPEN_ENVIRONMENTS = 100;
/** Same bound as the scanner's opaque arguments. */
const MAX_OPAQUE_ARGUMENT = 2000;

function expectFor(word: string, inMath: boolean): Expect | null {
  if (word === "begin" || word === "end") return word;
  if (VERBATIM_ENVIRONMENT_DEFINERS.has(word)) {
    return word === "lstnewenvironment" ? "verbatim-listing" : word === "newminted" ? "verbatim-minted" : "verbatim-name";
  }
  if (inMath && MATH_TEXT_COMMANDS.has(word)) return "math-text";
  if (word === "lstinline") return "code";
  if (word === "mintinline") return "name-then-code";
  if (OPAQUE_ARGUMENT_COMMANDS.has(word)) return "opaque";
  if (NAME_COMMANDS.has(word) || REFERENCE_COMMANDS.has(word) || CITATION_COMMANDS.has(word) || INPUT_COMMANDS.has(word)) {
    return "name";
  }
  return null;
}

function startState(): LatexStreamState {
  return {
    math: null, mathEnvironmentDepth: 0, environments: [], definedVerbatim: [], verbatimEnd: null, ended: false, expect: null,
    inOptional: false, nameOf: null, name: null, opaqueDepth: 0, opaqueChars: 0, mathTextDepth: 0,
    verbDelimiter: null, definitionGroups: 0, definitionDepth: 0, definitionLenient: false, definitionFresh: false,
  };
}

/** A paragraph break: delimiter math cannot cross it, and nothing waits for an
 * argument across it. Environments, verbatim and open definition groups go on. */
function endParagraph(state: LatexStreamState): void {
  if (state.math !== null && !state.math.startsWith("env:")) state.math = null;
  state.expect = null;
  state.inOptional = false;
  state.nameOf = null;
  state.name = null;
  state.opaqueDepth = 0;
  state.mathTextDepth = 0;
  state.verbDelimiter = null;
  state.definitionGroups = 0;
  state.definitionFresh = false;
}

/** Reads the content of an opaque brace argument up to, not including, its closing brace. */
function readOpaque(stream: StringStream, state: LatexStreamState): string | null {
  const start = stream.pos;
  while (!stream.eol()) {
    const ch = stream.peek()!;
    if (ch === "\\") {
      stream.next();
      if (!stream.eol()) stream.next();
    } else if (ch === "{") {
      state.opaqueDepth++;
      stream.next();
    } else if (ch === "}") {
      if (state.opaqueDepth === 1) {
        if (stream.pos > start) return "string";
        state.opaqueDepth = 0;
        stream.next();
        return "bracket";
      }
      state.opaqueDepth--;
      stream.next();
    } else stream.next();
  }
  state.opaqueChars += stream.pos - start;
  if (state.opaqueChars > MAX_OPAQUE_ARGUMENT) state.opaqueDepth = 0;
  return stream.pos > start ? "string" : null;
}

function defineVerbatim(state: LatexStreamState, name: string): void {
  if (state.definedVerbatim.length >= MAX_DEFINED_VERBATIM || !isDefinableVerbatimName(name)) return;
  if (!state.definedVerbatim.includes(name)) state.definedVerbatim = [...state.definedVerbatim, name];
}

/** Applies what the name argument that just closed means for the state. */
function finishName(state: LatexStreamState): void {
  const kind = state.nameOf;
  const name = state.name;
  state.nameOf = null;
  state.name = null;
  if (kind === "name-then-code") {
    state.expect = "code";
    return;
  }
  // Inside a definition, \begin and \end are part of a macro's text.
  if (name === null || state.definitionDepth > 0) return;
  if (kind === "verbatim-name" || kind === "verbatim-listing" || kind === "verbatim-minted") {
    for (const defined of definedVerbatimNames(name, kind === "verbatim-minted")) defineVerbatim(state, defined);
    if (kind === "verbatim-listing") {
      // The code run at the start and at the end of the environment.
      state.definitionGroups = 2;
      state.definitionLenient = false;
    }
    return;
  }
  if (kind === "begin") {
    if (VERBATIM_ENVIRONMENTS.has(name) || state.definedVerbatim.includes(name)) {
      state.verbatimEnd = `\\end{${name}}`;
      return;
    }
    if (MATH_ENVIRONMENTS.has(name) && state.math === null) {
      state.math = `env:${name}`;
      state.mathEnvironmentDepth = state.environments.length;
    }
    if (state.environments.length < MAX_OPEN_ENVIRONMENTS) state.environments.push(name);
  } else if (kind === "end") {
    if (name === "document") {
      state.ended = true;
      return;
    }
    const index = state.environments.lastIndexOf(name);
    if (index >= 0) state.environments.length = index;
    // The math environment ended, or an outer \end closed it along the way.
    const inEnvironmentMath = state.math !== null && state.math.startsWith("env:");
    if (inEnvironmentMath && (state.math === `env:${name}` || (index >= 0 && index <= state.mathEnvironmentDepth))) {
      state.math = null;
    }
  }
}

function token(stream: StringStream, state: LatexStreamState): string | null {
  if (state.ended) {
    stream.skipToEnd();
    return "comment";
  }
  if (state.verbatimEnd !== null) {
    const at = stream.string.indexOf(state.verbatimEnd, stream.pos);
    if (at < 0) {
      stream.skipToEnd();
      return "string";
    }
    if (at > stream.pos) {
      stream.pos = at;
      return "string";
    }
    state.verbatimEnd = null;
  }
  if (stream.sol()) {
    // CodeMirror calls `blankLine` for an empty line only; a line of blanks is
    // a paragraph break too.
    if (/^[ \t]*$/.test(stream.string)) {
      endParagraph(state);
      stream.skipToEnd();
      return null;
    }
    // A name does not run on to the next line, and the delimiter of \verb or
    // of delimited code is on the line of its command.
    state.nameOf = null;
    state.name = null;
    // Code in braces may still start on the next line.
    if (state.expect === "verb") state.expect = null;
    else if (state.expect === "code") state.expect = "opaque";
  }
  if (state.verbDelimiter !== null) {
    const delimiter = state.verbDelimiter;
    state.verbDelimiter = null;
    const at = stream.string.indexOf(delimiter, stream.pos + 1);
    if (at >= 0) {
      stream.pos = at + 1;
      return "string";
    }
  }
  if (state.opaqueDepth > 0) return readOpaque(stream, state);
  if (stream.eatSpace()) return null;

  const inMath = state.math !== null && state.mathTextDepth === 0;
  const ch = stream.peek()!;

  if (ch === "%") {
    stream.skipToEnd();
    return "comment";
  }
  if (state.nameOf !== null && ch !== "}" && ch !== "{" && ch !== "\\") {
    if (stream.match(/^[^{}%\\]+/)) {
      state.name = stream.current().trim();
      return "atom";
    }
  }

  const fresh = state.definitionFresh;
  state.definitionFresh = false;

  if (ch === "{") {
    stream.next();
    const expect = state.inOptional ? null : state.expect;
    if (!state.inOptional) state.expect = null;
    if (expect === "opaque" || expect === "code") {
      // Its closing brace is read by `readOpaque`, so it is not counted in the
      // depths below.
      state.opaqueDepth = 1;
      state.opaqueChars = 0;
      return "bracket";
    }
    if (state.definitionDepth > 0) state.definitionDepth++;
    else if (state.definitionGroups > 0 && !state.inOptional) {
      state.definitionGroups--;
      state.definitionDepth = 1;
    }
    if (state.mathTextDepth > 0) state.mathTextDepth++;
    else if (expect === "math-text") state.mathTextDepth = 1;
    else if (expect !== null && expect !== "verb") state.nameOf = expect;
    return "bracket";
  }
  if (ch === "}") {
    stream.next();
    // A closing brace ends the wait for an argument.
    if (!state.inOptional) state.expect = null;
    if (state.mathTextDepth > 0) state.mathTextDepth--;
    if (state.nameOf !== null) finishName(state);
    if (state.definitionDepth > 0) state.definitionDepth--;
    return "bracket";
  }
  if (ch === "[") {
    // \newminted[name]{language}{options}: the name is given here, and the
    // language that follows names nothing.
    if (state.expect === "verbatim-minted" && state.definitionDepth === 0 && !state.inOptional) {
      const named = stream.match(/^\[[ \t]*([a-zA-Z@]+\*?)[ \t]*\]/) as RegExpMatchArray | null;
      // Named or not, the language in the braces that follow defines nothing.
      state.expect = "name";
      if (named) {
        defineVerbatim(state, named[1]);
        return "atom";
      }
    }
    stream.next();
    const takesOptional = state.expect !== null && state.expect !== "verb";
    if (takesOptional || (state.definitionGroups > 0 && state.definitionDepth === 0)) state.inOptional = true;
    else state.expect = null;
    return "bracket";
  }
  if (ch === "]") {
    stream.next();
    state.inOptional = false;
    return "bracket";
  }

  // Content between two copies of a character: `\verb|x|`, `\lstinline|x|`,
  // `\mintinline{c}|x|`. Blanks may come before the first one.
  if ((state.expect === "code" || state.expect === "verb") && !state.inOptional && !/[\sa-zA-Z\\]/.test(ch) &&
      stream.string.indexOf(ch, stream.pos + 1) >= 0) {
    state.expect = null;
    state.verbDelimiter = ch;
    return token(stream, state);
  }

  // Anything else ends the wait for an argument, unless an optional one is open.
  if (!state.inOptional) state.expect = null;

  if (ch === "\\") {
    if (stream.match(/^\\verb(?![a-zA-Z@])\*?/)) {
      if (!state.inOptional) state.expect = "verb";
      return "tagName";
    }
    if (stream.match(/^\\[a-zA-Z@]+/)) {
      const word = stream.current().slice(1);
      if (STARRED_COMMANDS.has(word)) stream.eat("*");
      if (state.inOptional) return "tagName";
      const groups = DEFINITION_GROUPS.get(word);
      // A definition inside a definition body is already covered by the body.
      if (groups !== undefined && state.definitionDepth === 0) {
        state.definitionGroups = groups;
        state.definitionLenient = false;
        state.definitionFresh = true;
      } else if (DEF_PRIMITIVES.has(word) && state.definitionDepth === 0) {
        state.definitionGroups = 1;
        state.definitionLenient = true;
      } else if (state.definitionGroups > 0 && state.definitionDepth === 0 && !state.definitionLenient) {
        // `\newcommand\name{...}`: the bare name stands for the name group.
        state.definitionGroups = fresh ? state.definitionGroups - 1 : 0;
      }
      state.expect = expectFor(word, inMath);
      return "tagName";
    }
    stream.next();
    const symbol = stream.next();
    if (state.mathTextDepth === 0 && !state.math?.startsWith("env:")) {
      if (symbol === "(" || symbol === "[") {
        if (state.math === null) {
          state.math = symbol === "(" ? "\\)" : "\\]";
          return "keyword";
        }
      } else if ((symbol === ")" && state.math === "\\)") || (symbol === "]" && state.math === "\\]")) {
        state.math = null;
        return "keyword";
      }
    }
    return "tagName";
  }

  // Text between the groups of a definition means there are no more groups.
  if (state.definitionGroups > 0 && state.definitionDepth === 0 && !state.definitionLenient && !state.inOptional) {
    state.definitionGroups = 0;
  }

  if (ch === "$") {
    stream.next();
    const double = stream.peek() === "$";
    if (state.mathTextDepth > 0 || state.math?.startsWith("env:")) {
      if (double) stream.next();
      return "keyword";
    }
    if (state.math === null) {
      if (double) stream.next();
      state.math = double ? "$$" : "$";
    } else if (state.math === "$") {
      state.math = null;
    } else if (state.math === "$$" && double) {
      stream.next();
      state.math = null;
    }
    return "keyword";
  }

  if (inMath) {
    if (stream.match(/^[a-zA-Z]+/)) return "variableName.special";
    if (stream.match(/^(?:\d+\.?\d*|\.\d+)/)) return "number";
    if (stream.match(/^[+\-*/=<>^_&|!,.;:()']+/)) return "operator";
    stream.next();
    return null;
  }

  if (!stream.match(/^[^\\{}[\]$%\s]+/)) stream.next();
  return null;
}

export const latexStreamParser: StreamParser<LatexStreamState> = {
  name: "latex",
  startState,
  copyState: (state) => ({ ...state, environments: [...state.environments] }),
  token,
  blankLine: endParagraph,
  languageData: {
    commentTokens: { line: "%" },
    // No backtick, which opens a LaTeX quote, and no `$`, whose pairing depends
    // on whether the cursor is inside math.
    closeBrackets: { brackets: ["(", "[", "{"] },
  },
};

export const latexLanguage = StreamLanguage.define(latexStreamParser);
