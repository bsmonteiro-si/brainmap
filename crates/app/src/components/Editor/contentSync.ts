import { Annotation, type ChangeSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** Marks a transaction that brings the document in line with the store (a
 * save that formatted tables, an external change), as opposed to an edit. */
export const contentSync = Annotation.define<boolean>();

/** CodeMirror holds every document with LF line endings. */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

type Change = { from: number; to: number; insert: string };

/** One change that spans everything between the common prefix and suffix. */
function spanChange(before: string, after: string, offset: number): Change[] {
  if (before === after) return [];
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return [{ from: offset + start, to: offset + before.length - end, insert: after.slice(start, after.length - end) }];
}

const DELIMITER_ROW_RE = /^[|:\-\s]*-[|:\-\s]*$/;

/** Whether line `i` is where a table has its delimiter row: second in a block
 * of pipe lines. A data row can hold only dashes too, and they are its text. */
function isDelimiterLine(lines: string[], i: number): boolean {
  const isPipeLine = (line?: string) => line !== undefined && line.trimStart().startsWith("|");
  return DELIMITER_ROW_RE.test(lines[i]) && isPipeLine(lines[i - 1]) && !isPipeLine(lines[i - 2]);
}

/** End of the run of `padding` characters that starts at `from`. */
function paddingEnd(text: string, from: number, padding: string): number {
  let end = from;
  while (end < text.length && padding.includes(text[end])) end++;
  return end;
}

/** Changes for a line where only the padding differs (spaces, and dashes in a
 * delimiter row), each confined to one run of it, or where text is added or
 * removed at the end, as formatting does to a row with too few or too many
 * cells. A cursor in the part both lines share stays in its cell. Null when
 * the lines differ in anything else. */
function paddingChanges(before: string, after: string, offset: number, padding: string): Change[] | null {
  const changes: Change[] = [];
  let b = 0;
  let a = 0;
  for (;;) {
    const bEnd = paddingEnd(before, b, padding);
    const aEnd = paddingEnd(after, a, padding);
    changes.push(...spanChange(before.slice(b, bEnd), after.slice(a, aEnd), offset + b));
    if (bEnd === before.length) {
      const end = offset + bEnd;
      if (aEnd < after.length) changes.push({ from: end, to: end, insert: after.slice(aEnd) });
      return changes;
    }
    if (aEnd === after.length) {
      changes.push({ from: offset + bEnd, to: offset + before.length, insert: "" });
      return changes;
    }
    if (before[bEnd] !== after[aEnd]) return null;
    b = bEnd + 1;
    a = aEnd + 1;
  }
}

/**
 * The changes that turn `before` into `after`, kept small so that the cursor
 * and the scroll position map through them: CodeMirror moves a position inside
 * replaced text to the start of the replacement. Formatting a table keeps the
 * number of lines and mostly moves spaces, so those are compared line by line.
 * When the number of lines differs, everything between the first and the last
 * difference is one change, and a cursor inside it does move to its start.
 */
export function syncChanges(before: string, after: string): Change[] {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  if (beforeLines.length !== afterLines.length) return spanChange(before, after, 0);

  const changes: Change[] = [];
  let offset = 0;
  beforeLines.forEach((line, i) => {
    if (line !== afterLines[i]) {
      const padding = isDelimiterLine(beforeLines, i) && isDelimiterLine(afterLines, i) ? " \t-" : " \t";
      changes.push(...(paddingChanges(line, afterLines[i], offset, padding) ?? spanChange(line, afterLines[i], offset)));
    }
    offset += line.length + 1;
  });
  return changes;
}

/** Bring `view` in line with `content`, moving the user as little as
 * `syncChanges` allows. */
export function syncContent(view: EditorView, content: string) {
  const before = view.state.doc.toString();
  const after = normalizeLineEndings(content);
  if (before === after) return;
  const changes: ChangeSpec = syncChanges(before, after);
  view.dispatch({ changes, annotations: contentSync.of(true) });
}
