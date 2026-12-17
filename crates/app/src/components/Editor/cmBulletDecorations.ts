/**
 * CodeMirror 6 extension that replaces unordered list markers (`-`, `*`, `+`)
 * with depth-aware bullet characters. Bullet shape is configurable via BulletStyle.
 */
import {
  EditorView,
  Decoration,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import { RangeSetBuilder, StateField, type Text, type Extension } from "@codemirror/state";
import { BULLET_PRESETS, type BulletStyle } from "../../stores/uiStore";
import { scanFencedBlocks } from "./cmMarkdownDecorations";

const BULLET_RE = /^(\s*)([-*+]) /;
/** Lines that are task-list checkboxes — bullet is replaced by the checkbox widget. */
const CHECKBOX_RE = /^(\s*(?:[-*+]|\d+[.)]) )\[([ xX]?)\]/;

/** Hardcoded to match cmListNesting.ts INDENT = "    " (4 spaces). */
const INDENT_SIZE = 4;

// Which lines get this widget, and its width in App.css, are mirrored by
// listLineIndent in cmListSpacing.ts and the --list-marker rules. Change them together.
class BulletWidget extends WidgetType {
  constructor(readonly char: string) { super(); }

  eq(other: BulletWidget): boolean {
    return this.char === other.char;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.textContent = this.char;
    span.className = "cm-bullet-widget";
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const widgetCache = new Map<string, BulletWidget>();
function getWidget(char: string): BulletWidget {
  let w = widgetCache.get(char);
  if (!w) { w = new BulletWidget(char); widgetCache.set(char, w); }
  return w;
}

export interface BulletMatch {
  lineNumber: number;
  /** Offset of the marker character (e.g. `-`) */
  markerFrom: number;
  /** Offset after the marker (before the space) */
  markerTo: number;
  /** Nesting depth (0-based) */
  depth: number;
}

export function scanBullets(doc: Text): BulletMatch[] {
  const fenced = new Set<number>();
  for (const b of scanFencedBlocks(doc)) {
    for (let ln = b.startLine; ln <= b.endLine; ln++) fenced.add(ln);
  }
  const results: BulletMatch[] = [];
  for (let i = 1; i <= doc.lines; i++) {
    if (fenced.has(i)) continue;
    const line = doc.line(i);
    const m = line.text.match(BULLET_RE);
    if (m && !CHECKBOX_RE.test(line.text)) {
      const indent = m[1].length;
      results.push({
        lineNumber: i,
        markerFrom: line.from + indent,
        markerTo: line.from + indent + 1,
        depth: Math.floor(indent / INDENT_SIZE),
      });
    }
  }
  return results;
}

export function buildBulletDecorations(doc: Text, preset: [string, string, string]): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const m of scanBullets(doc)) {
    const char = preset[m.depth % 3];
    builder.add(
      m.markerFrom,
      m.markerTo,
      Decoration.replace({ widget: getWidget(char) }),
    );
  }
  return builder.finish();
}

export function bulletDecorations(style: BulletStyle): Extension {
  const preset = BULLET_PRESETS[style];

  return StateField.define<DecorationSet>({
    create(state) {
      return buildBulletDecorations(state.doc, preset);
    },
    update(value, tr) {
      if (!tr.docChanged) return value;
      return buildBulletDecorations(tr.state.doc, preset);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}
