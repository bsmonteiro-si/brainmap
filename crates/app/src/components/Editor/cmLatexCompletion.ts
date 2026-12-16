import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { isTexFile } from "../../utils/fileExtensions";
import { latexDocOf } from "./cmLatexState";
import { LATEX_COMMANDS, LATEX_ENVIRONMENTS, commandSnippet } from "./latexCommands";
import { CITATION_COMMANDS, INPUT_COMMANDS, REFERENCE_COMMANDS, isCursorInOpaque, type LatexDoc } from "./latexScan";

export interface LatexCompletionDeps {
  /** Workspace-relative path of the open file. */
  path: string;
  /** The workspace's files, read when a completion runs. */
  workspaceFiles: () => readonly string[];
}

const PLAIN_COMMAND_OPTIONS: readonly Completion[] = LATEX_COMMANDS.map((info) => ({
  label: `\\${info.name}`, detail: info.detail, type: "function",
}));

/** With braces and tab stops for the commands that take arguments. */
const COMMAND_OPTIONS: readonly Completion[] = LATEX_COMMANDS.map((info, i) =>
  info.snippet ? snippetCompletion(info.snippet, PLAIN_COMMAND_OPTIONS[i]) : PLAIN_COMMAND_OPTIONS[i],
);

const KNOWN_COMMANDS = new Set(PLAIN_COMMAND_OPTIONS.map((option) => option.label));

/** How much of the line before the cursor is looked at. A command and the
 * argument being typed fit many times over; the bound keeps the patterns below
 * linear on a pathological line. */
const LOOK_BEHIND = 300;

/** A command name being typed: a backslash that is not itself escaped, then letters. */
const COMMAND_PREFIX = /(?<!\\)(?:\\\\)*(\\[a-zA-Z@]*)$/;
/** The argument being typed inside the braces of a command. */
const ARGUMENT_PREFIX = /\\([a-zA-Z]+)\*?(?:\[[^\]]*\])*\{([^{}\\]*)$/;
const VALID_COMMAND = /^\\[a-zA-Z@]*$/;
const VALID_NAME = /^[^{}\\,\s]*$/;

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** `target` as a path relative to the directory of `fromFile`, both workspace-relative. */
export function relativeTexPath(fromFile: string, target: string): string {
  const fromDir = fromFile.split("/").slice(0, -1);
  const parts = target.split("/");
  let shared = 0;
  while (shared < fromDir.length && shared < parts.length - 1 && fromDir[shared] === parts[shared]) shared++;
  return [...fromDir.slice(shared).map(() => ".."), ...parts.slice(shared)].join("/").replace(/\.tex$/i, "");
}

function environmentOptions(latex: LatexDoc, pos: number, closing: boolean): Completion[] {
  const names = unique([...LATEX_ENVIRONMENTS, ...latex.environments.map((e) => e.name)]);
  // For \end{, the environment that is open at the cursor comes first.
  const open = closing
    ? latex.problems.filter((p) => p.kind === "unclosed-begin" && p.range.from < pos).pop()?.name
    : undefined;
  return unique(open ? [open, ...names] : names).map((name) => ({
    label: name, type: "class", boost: name === open ? 50 : 0,
  }));
}

function argumentOptions(command: string, latex: LatexDoc, deps: LatexCompletionDeps, pos: number): Completion[] | null {
  if (command === "begin" || command === "end") return environmentOptions(latex, pos, command === "end");
  if (REFERENCE_COMMANDS.has(command)) {
    return unique(latex.labels.map((l) => l.name)).map((label) => ({ label, type: "variable" }));
  }
  if (CITATION_COMMANDS.has(command)) {
    return unique(latex.bibitems).map((label) => ({ label, type: "variable" }));
  }
  if (INPUT_COMMANDS.has(command)) {
    return deps.workspaceFiles()
      .filter((file) => isTexFile(file) && file !== deps.path)
      .map((file) => ({ label: relativeTexPath(deps.path, file), type: "text" }));
  }
  return null;
}

/** Options for the commands the document defines, with braces for their mandatory arguments. */
function definedCommandOptions(latex: LatexDoc, withArguments: boolean): Completion[] {
  const options: Completion[] = [];
  const seen = new Set<string>(KNOWN_COMMANDS);
  for (const macro of latex.macros) {
    if (seen.has(macro.name)) continue;
    seen.add(macro.name);
    const plain: Completion = { label: macro.name, detail: "defined here", type: "function" };
    const mandatory = macro.argCount - (macro.optionalFirst ? 1 : 0);
    options.push(withArguments && mandatory > 0 ? snippetCompletion(commandSnippet(macro.name.slice(1), mandatory), plain) : plain);
  }
  return options;
}

/**
 * Whether nothing is left to complete at the end of `word`: it is an option
 * that inserts nothing more than itself, and it begins no other option. An
 * open popup would then only take the arrow keys and Enter from the document.
 * A command that completes to itself plus braces is not complete.
 */
function isComplete(word: string, options: readonly Completion[]): boolean {
  let found = false;
  for (const option of options) {
    if (option.label === word) {
      if (option.apply !== undefined) return false;
      found = true;
    } else if (option.label.startsWith(word)) return false;
  }
  return found;
}

/** A result for the word `head` before the cursor and `tail` after it. */
function resultFor(pos: number, head: string, tail: string, options: Completion[], shape: RegExp): CompletionResult | null {
  if (tail === "" && isComplete(head, options)) return null;
  // The popup filters on everything from `from` to `to`. The letters after
  // the cursor are part of that only when the cursor is inside an existing
  // option (which is then replaced whole); a command typed in front of other
  // letters is matched by what was typed.
  const insideOption = tail !== "" && options.some((o) => o.label === head + tail);
  return {
    from: pos - head.length,
    to: insideOption ? pos + tail.length : pos,
    options,
    // Checked on every keystroke while the popup is open: it closes as soon
    // as the word is complete.
    validFor: (text) => shape.test(text) && !isComplete(text, options),
  };
}

/** Completion for a LaTeX document: by what the cursor is inside. */
export function latexCompletionSource(deps: LatexCompletionDeps): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(Math.max(0, pos - line.from - LOOK_BEHIND), pos - line.from);
    const after = line.text.slice(pos - line.from);
    const latex = latexDocOf(state);
    if (isCursorInOpaque(latex, pos, line.from)) return null;

    const argument = ARGUMENT_PREFIX.exec(before);
    if (argument) {
      const options = argumentOptions(argument[1], latex, deps, pos);
      if (options) {
        // In a comma list, only the name the cursor is in is replaced.
        const head = argument[2].slice(argument[2].lastIndexOf(",") + 1).trimStart();
        return resultFor(pos, head, /^[^{},\s\\]*/.exec(after)![0], options, VALID_NAME);
      }
    }

    const command = COMMAND_PREFIX.exec(before);
    if (command && (command[1].length > 1 || context.explicit)) {
      const tail = /^[a-zA-Z@]*/.exec(after)![0];
      // A command that already has its braces gets no second pair.
      const hasBraces = after[tail.length] === "{";
      const options = [...(hasBraces ? PLAIN_COMMAND_OPTIONS : COMMAND_OPTIONS), ...definedCommandOptions(latex, !hasBraces)];
      return resultFor(pos, command[1], tail, options, VALID_COMMAND);
    }
    return null;
  };
}

/** The completion popup opens without a selected option: Enter keeps its
 * meaning in the document until the user picks an option with the arrow keys.
 * Tab takes the first one (cmLatexTyping.ts). */
export function latexCompletion(deps: LatexCompletionDeps): Extension {
  return autocompletion({
    override: [latexCompletionSource(deps)],
    activateOnTyping: true,
    selectOnOpen: false,
    icons: false,
  });
}
