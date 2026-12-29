/** Showing `--` as an em dash. The file keeps the two hyphens. */

export const EM_DASH = "\u2014";

/** Exactly two hyphens: not a rule (`---`), a table line (`:--:`), an arrow (`-->`,
 * `<--`), a comment (`<!--`), nor escaped. */
const TWO_HYPHENS_RE = /(?<![-:|\u2013\u2014<!\\])--(?![-:|\u2013\u2014>])/g;
/** Inline code, inline math, link addresses and comments. */
const VERBATIM_RE = /`[^`]+`|\[!math\s+[^\]]+\]|\]\([^)]*\)|<!--.*?-->/g;
const STARTS_WITH_LETTER_RE = /^[\p{L}\p{N}]/u;

/** Offsets in a source line of the `--` that stand for a dash. Leaves out
 * command options (`--flag`), paths, anchors and assignments (`a/b--c`,
 * `#x--y`). Give it the whole line: what is around the hyphens decides. */
export function findEmDashes(line: string): number[] {
  if (!line.includes("--")) return [];
  const verbatim = [...line.matchAll(VERBATIM_RE)].map((m) => [m.index, m.index + m[0].length]);
  return [...line.matchAll(TWO_HYPHENS_RE)]
    .map((m) => m.index)
    .filter((at) => !verbatim.some(([from, to]) => at >= from && at < to) && !isOption(line, at) && !isPath(line, at));
}

/** `--flag`, also in `(--flag)` and `f(--flag)`. Not `--aside--`. */
function isOption(line: string, at: number): boolean {
  const after = line.slice(at + 2, wordEnd(line, at + 2));
  if (!STARTS_WITH_LETTER_RE.test(after) || /--[.,;:!?)]*$/.test(after)) return false;
  return at === 0 || /[\s([{"']/.test(line[at - 1]);
}

function isPath(line: string, at: number): boolean {
  // Link addresses and code next to the hyphens are not part of the word.
  const word = line.slice(wordStart(line, at), wordEnd(line, at + 2)).replace(VERBATIM_RE, "");
  return /[/#=_\\]|^www\./.test(word);
}

function wordStart(line: string, at: number): number {
  while (at > 0 && !/\s/.test(line[at - 1])) at--;
  return at;
}

function wordEnd(line: string, at: number): number {
  while (at < line.length && !/\s/.test(line[at])) at++;
  return at;
}

export function withEmDashes(line: string): string {
  let result = "";
  let last = 0;
  for (const at of findEmDashes(line)) {
    result += line.slice(last, at) + EM_DASH;
    last = at + 2;
  }
  return result + line.slice(last);
}
