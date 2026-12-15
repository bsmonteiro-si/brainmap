import { codeFolding, foldGutter, foldKeymap, foldService } from "@codemirror/language";
import { Prec, type Extension, type Text } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { latexDocOf } from "./cmLatexState";
import type { LatexDoc } from "./latexScan";

/** Index of the first item that starts at or after `pos`, in a list sorted by start. */
function firstAtOrAfter<T>(items: readonly T[], start: (item: T) => number, pos: number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (start(items[mid]) < pos) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** The fold that hides the lines after `lineNumber` up to the last non-blank
 * line before `limit`, or null when there is nothing to hide. `limit` is a
 * position on the first line that must stay visible. */
function foldUpTo(doc: Text, lineNumber: number, lineTo: number, limit: number): { from: number; to: number } | null {
  let last = doc.lineAt(limit).number - 1;
  while (last > lineNumber && doc.line(last).text.trim() === "") last--;
  return last > lineNumber ? { from: lineTo, to: doc.line(last).to } : null;
}

/**
 * What folds at the line that starts at `lineFrom`: the body of an environment
 * that begins there, else the content of a section that starts there, else the
 * preamble on the `\documentclass` line.
 *
 * Only `lineFrom` is taken from the caller. CodeMirror passes the end of the
 * line block, which for a line that is already folded lies past the hidden
 * lines; a fold computed from it would be empty or inverted.
 */
export function latexFoldRange(doc: Text, latex: LatexDoc, lineFrom: number): { from: number; to: number } | null {
  const line = doc.lineAt(lineFrom);
  const lineNumber = line.number;
  const lineTo = line.to;

  const { environments, sections } = latex;
  for (let i = firstAtOrAfter(environments, (e) => e.begin.from, lineFrom); i < environments.length; i++) {
    const environment = environments[i];
    if (environment.begin.from > lineTo) break;
    const fold = foldUpTo(doc, lineNumber, lineTo, environment.end.from);
    if (fold) return fold;
  }

  const index = firstAtOrAfter(sections, (s) => s.from, lineFrom);
  if (index < sections.length && sections[index].from <= lineTo) {
    const section = sections[index];
    const next = sections.slice(index + 1).find((s) => s.level <= section.level);
    // Past the last line when the section runs to the end of the document.
    let limit = doc.length + 1;
    if (next) limit = next.from;
    if (section.containerEnd !== null) limit = Math.min(limit, section.containerEnd);
    if (latex.endDocument && latex.endDocument.from > section.from) limit = Math.min(limit, latex.endDocument.from);
    if (limit > doc.length) {
      let last = doc.lines;
      while (last > lineNumber && doc.line(last).text.trim() === "") last--;
      return last > lineNumber ? { from: lineTo, to: doc.line(last).to } : null;
    }
    return foldUpTo(doc, lineNumber, lineTo, limit);
  }

  const { documentclass, beginDocument } = latex;
  if (documentclass && beginDocument && documentclass.from >= lineFrom && documentclass.from <= lineTo) {
    return foldUpTo(doc, lineNumber, lineTo, beginDocument.from);
  }
  return null;
}

/** Folding of environments, sections and the preamble, with a fold gutter. */
export function latexFolding(): Extension {
  return [
    foldService.of((state, lineFrom) => latexFoldRange(state.doc, latexDocOf(state), lineFrom)),
    codeFolding(),
    foldGutter(),
    Prec.high(keymap.of(foldKeymap)),
  ];
}
