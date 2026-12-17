/**
 * CodeMirror 6 extension that lays out list item lines: extra vertical spacing
 * and a hanging indent, so the wrapped rows of an item start under its text
 * and not under its marker.
 *
 * A list line starts with `- `, `* `, `+ `, `N. `, `N) ` or one of the lettered
 * and roman markers that get the ordered widget (`a. `, `iv. `), after optional
 * leading whitespace. Each gets a line decoration with the `cm-list-line`
 * class, a class for the widget that stands before the text, the width of
 * what is shown as typed before the text (`--list-text`) and, for an ordered
 * item, the width of its marker (`--list-marker-text`). App.css turns those
 * into `line-height`, `padding-left` and `text-indent`.
 *
 * Every width that moves a line is part of its decoration, so that CodeMirror
 * sees the change and measures the line again. Never change the indent of a
 * line through a style CodeMirror does not know about: its height map goes
 * stale and clicks land on the wrong line.
 */
import {
  EditorView,
  ViewPlugin,
  ViewUpdate,
  Decoration,
  type DecorationSet,
} from "@codemirror/view";
import {
  RangeSetBuilder,
  StateEffect,
  countColumn,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { scanFencedBlocks } from "./cmMarkdownDecorations";
import { ORDERED_RE } from "./cmOrderedListDecorations";

/** The markers that never get the ordered widget: a bullet, or a number with a parenthesis. */
const PLAIN_MARKER_RE = /^(\s*)([-*+]|\d+\)) /;
const BULLET_MARKER_RE = /^[-*+]$/;
/** Same lines as CHECKBOX_RE in cmCheckboxDecorations.ts, plus the spaces after the box. */
const TASK_BOX_RE = /^\s*(?:[-*+]|\d+[.)]) \[[ xX]?\]( *)/;

/**
 * Leading whitespace beyond this many columns does not add to the hanging
 * indent. A marker behind 90 spaces would otherwise leave a text column of one
 * or two characters.
 */
export const MAX_HANG_COLS = 32;
const MAX_GAP = 4;

/**
 * What stands between the start of a list line and its text.
 *
 * `marker` names the widget that replaces the marker, or `none` when the marker
 * is shown as typed. The other extensions decide that (cmBulletDecorations,
 * cmOrderedListDecorations, cmCheckboxDecorations); this must agree with them.
 * The text starts after the spaces that follow the marker or the box (`gapOf`).
 */
export interface ListLineIndent {
  marker: "bullet" | "ordered" | "task" | "none";
  /** Width of the leading whitespace, in columns. */
  cols: number;
  /** The characters shown as typed between the leading whitespace or the widget and the text, as far as they count toward the indent. */
  typed: string;
  /** An ordered marker with its dot, as its widget shows it; empty for the other kinds. */
  markerText: string;
}

/**
 * The spaces before the text that count toward the indent. As in CommonMark,
 * up to four spaces after a marker belong to the item; with more, the content
 * starts one space after it. The same limit is applied after a task box. It
 * keeps a long run of spaces from widening the indent without bound, as
 * MAX_HANG_COLS does for the leading whitespace.
 */
function gapOf(spaces: number): string {
  return " ".repeat(spaces > MAX_GAP ? 1 : spaces);
}

export function listLineIndent(text: string, tabSize: number): ListLineIndent | null {
  const ordered = ORDERED_RE.exec(text);
  const m = ordered ?? PLAIN_MARKER_RE.exec(text);
  if (!m) return null;
  const cols = countColumn(m[1], tabSize);
  // The checkbox replaces the marker and the box. While the cursor is on the
  // line it gives way to the typed `- [ ]`; the indent stays at the checkbox
  // width then, so that entering a task item does not rewrap it.
  const box = TASK_BOX_RE.exec(text);
  if (box) return { marker: "task", cols, typed: gapOf(box[1].length), markerText: "" };
  const gap = gapOf(1 + /^ */.exec(text.slice(m[0].length))![0].length);
  if (ordered) return { marker: "ordered", cols, typed: gap, markerText: `${m[2]}.` };
  if (BULLET_MARKER_RE.test(m[2])) return { marker: "bullet", cols, typed: gap, markerText: "" };
  return { marker: "none", cols, typed: m[2] + gap, markerText: "" };
}

/**
 * Width of a text in the editor font, in em. Null where it cannot be measured.
 * `bold` measures in the weight of the ordered marker widget.
 */
export type TextMeasurer = (text: string, bold?: boolean) => number | null;

/**
 * `sizePx` is the size the text is laid out at, which is the editor font size
 * times the UI zoom: system fonts space their glyphs differently per size.
 */
export interface EditorFont {
  family: string;
  sizePx: number;
}

/** font-weight of `.cm-ordered-marker-widget` in App.css. */
const MARKER_WEIGHT = 600;

function plainFont(font: EditorFont): string {
  return `${font.sizePx}px ${font.family}`;
}

function boldFont(font: EditorFont): string {
  return `${MARKER_WEIGHT} ${plainFont(font)}`;
}

/**
 * Measures on a canvas, which needs no layout. Without a canvas (jsdom) or
 * with a family the canvas rejects, nothing is measured and the widths fall
 * back to `ch`, which is exact for monospace fonts.
 */
export function createTextMeasurer(font: EditorFont): TextMeasurer {
  if (typeof OffscreenCanvas === "undefined") return () => null;
  const ctx = new OffscreenCanvas(1, 1).getContext("2d");
  if (!ctx) return () => null;
  const rejected = "1px serif";
  ctx.font = rejected;
  ctx.font = plainFont(font);
  if (ctx.font === rejected) return () => null;
  const cache = new Map<string, number>();
  return (text, bold = false) => {
    const key = `${bold ? "b" : "p"}${text}`;
    let em = cache.get(key);
    if (em === undefined) {
      ctx.font = bold ? boldFont(font) : plainFont(font);
      em = ctx.measureText(text).width / font.sizePx;
      cache.set(key, em);
    }
    return em;
  };
}

function emLength(em: number): string {
  return `${+em.toFixed(4)}em`;
}

/** The `--list-text` value: leading whitespace plus the typed characters. */
export function listTextWidth(indent: ListLineIndent, measure: TextMeasurer): string {
  const cols = Math.min(indent.cols, MAX_HANG_COLS);
  const space = measure(" ");
  const typed = measure(indent.typed);
  if (space === null || typed === null) return `${cols + indent.typed.length}ch`;
  return emLength(cols * space + typed);
}

/**
 * The `--list-marker-text` value: the text of an ordered marker, in the em of
 * whichever element uses it (the line, or the widget with its smaller font).
 */
export function markerTextWidth(markerText: string, measure: TextMeasurer): string {
  const em = measure(markerText, true);
  return em === null ? `${markerText.length}ch` : emLength(em);
}

const decoCache = new Map<string, Decoration>();

function listLineDeco(indent: ListLineIndent, first: boolean, measure: TextMeasurer): Decoration {
  const cls = `cm-list-line cm-list-${indent.marker}${first ? " cm-list-first" : ""}`;
  const style = `--list-text:${listTextWidth(indent, measure)}`
    + (indent.markerText ? `;--list-marker-text:${markerTextWidth(indent.markerText, measure)}` : "");
  const key = `${cls}|${style}`;
  let deco = decoCache.get(key);
  if (!deco) {
    deco = Decoration.line({ class: cls, attributes: { style } });
    decoCache.set(key, deco);
  }
  return deco;
}

function fencedLines(state: EditorState): Set<number> {
  const fenced = new Set<number>();
  for (const b of scanFencedBlocks(state.doc)) {
    for (let ln = b.startLine; ln <= b.endLine; ln++) fenced.add(ln);
  }
  return fenced;
}

/** Exported for testing. `ranges` are the document ranges to decorate. */
export function buildListLineDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  measure: TextMeasurer,
  fenced: ReadonlySet<number> = fencedLines(state),
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of ranges) {
    let prevWasList = false;
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      const indent = fenced.has(line.number)
        ? null
        : listLineIndent(line.text, state.tabSize);
      if (indent) {
        builder.add(line.from, line.from, listLineDeco(indent, !prevWasList, measure));
      }
      prevWasList = indent !== null;
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

/** Dispatched when the editor font finished loading and changed the measured widths. */
const fontMetricsChanged = StateEffect.define<null>();

/** Text whose width changes when the editor font does. */
const FONT_SAMPLE = " -[x] 0)";

/** Widths of the sample in both weights, to tell whether a loaded font changed anything. */
function fontSignature(measure: TextMeasurer): string {
  return `${measure(FONT_SAMPLE)}|${measure(FONT_SAMPLE, true)}`;
}

class ListSpacingPlugin {
  decorations: DecorationSet;
  private fenced: Set<number>;
  private measure: TextMeasurer;
  /** `fontSignature` of `measure` when it was created. */
  private signature: string;
  private destroyed = false;

  constructor(private readonly view: EditorView, private readonly font: EditorFont) {
    this.measure = createTextMeasurer(font);
    this.signature = fontSignature(this.measure);
    this.fenced = fencedLines(view.state);
    this.decorations = this.build(view);
    this.remeasureWhenFontLoads();
  }

  private build(view: EditorView): DecorationSet {
    return buildListLineDecorations(view.state, view.visibleRanges, this.measure, this.fenced);
  }

  /**
   * Bundled fonts load lazily (fonts.ts): the first editor that uses one is
   * measured with the fallback font until the face arrives. `fonts.load` is
   * used and not the `loadingdone` event, which did not fire in a hidden
   * WKWebView window although the face had loaded.
   */
  private remeasureWhenFontLoads() {
    const fonts = document.fonts;
    if (!fonts) return;
    // Static families ship the marker's weight as a face of its own.
    const loading = Promise.all([plainFont(this.font), boldFont(this.font)].map((f) => fonts.load(f, FONT_SAMPLE)));
    loading.then(() => {
      if (this.destroyed) return;
      const next = createTextMeasurer(this.font);
      const signature = fontSignature(next);
      if (signature === this.signature) return;
      this.measure = next;
      this.signature = signature;
      this.view.dispatch({ effects: fontMetricsChanged.of(null) });
    }, () => {
      // A family the font loader cannot parse: the canvas rejected it too.
    });
  }

  update(update: ViewUpdate) {
    if (update.docChanged) this.fenced = fencedLines(update.state);
    const remeasured = update.transactions.some((tr) => tr.effects.some((e) => e.is(fontMetricsChanged)));
    if (update.docChanged || update.viewportChanged || remeasured) {
      this.decorations = this.build(update.view);
    }
  }

  destroy() {
    this.destroyed = true;
  }
}

/** `font` is the font the editor's lines are set in. */
export function listSpacing(font: EditorFont): Extension {
  return ViewPlugin.define((view) => new ListSpacingPlugin(view, font), {
    decorations: (v) => v.decorations,
  });
}
