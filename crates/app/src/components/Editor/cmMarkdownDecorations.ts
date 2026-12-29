/**
 * CodeMirror 6 extension that decorates markdown elements in the editor:
 * - Horizontal rules (cursor-aware)
 * - Blockquotes (left border + tint)
 * - Fenced code blocks (background + border)
 * - Inline code (background pill via tree walk)
 * - Image URL dimming (cursor-aware)
 * - Link markup dimming (cursor-aware)
 */
import {
  EditorView,
  Decoration,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import { Annotation, RangeSetBuilder, StateField, type Text, type Extension } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { formatTable, isTableFormatted, parseCells, parseCellRanges, parseAlignment, DELIM_CELL_RE, type Alignment } from "./tableFormatter";
import { checkboxState, isChecklist, toggledCheckbox } from "./tableCheckboxes";
import { withEmDashes } from "../../utils/emDash";
import { contentSync } from "./contentSync";
import { scanCallouts } from "./cmCalloutDecorations";
import { CALLOUT_TYPES, CALLOUT_FALLBACK } from "./calloutTypes";
import katex from "katex";

// ---------------------------------------------------------------------------
// Shared utility: scan fenced code blocks
// ---------------------------------------------------------------------------
export interface FencedBlock {
  /** Line number of opening fence */
  startLine: number;
  /** Line number of closing fence (or last doc line if unclosed) */
  endLine: number;
  /** Language identifier from the opening fence (e.g., "mermaid", "typescript"), if present */
  lang?: string;
}

const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;

/**
 * Scan document for fenced code block ranges.
 * Returns array of { startLine, endLine } (1-based line numbers).
 */
export function scanFencedBlocks(doc: Text): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let startLine = 0;
  let currentLang: string | undefined;

  for (let i = 1; i <= doc.lines; i++) {
    const text = doc.line(i).text;
    const fenceMatch = text.match(FENCE_OPEN_RE);

    if (fenceMatch) {
      if (!inFence) {
        inFence = true;
        fenceChar = fenceMatch[1][0];
        fenceLen = fenceMatch[1].length;
        startLine = i;
        const afterFence = text.slice(fenceMatch[0].length).trim();
        currentLang = afterFence || undefined;
      } else {
        // Closing fence must use same char and at least same length
        const trimmed = text.trim();
        if (
          trimmed[0] === fenceChar &&
          trimmed.length >= fenceLen &&
          trimmed === fenceChar.repeat(trimmed.length)
        ) {
          blocks.push({ startLine, endLine: i, lang: currentLang });
          inFence = false;
          fenceChar = "";
          fenceLen = 0;
          currentLang = undefined;
        }
      }
    }
  }

  // Unclosed fence extends to document end
  if (inFence) {
    blocks.push({ startLine, endLine: doc.lines, lang: currentLang });
  }

  return blocks;
}

/**
 * Build a Set of line numbers that fall inside fenced code blocks.
 */
function fencedLineSet(blocks: FencedBlock[]): Set<number> {
  const set = new Set<number>();
  for (const b of blocks) {
    for (let ln = b.startLine; ln <= b.endLine; ln++) {
      set.add(ln);
    }
  }
  return set;
}

// ---------------------------------------------------------------------------
// Line classifiers
// ---------------------------------------------------------------------------
const HR_RE = /^(\*{3,}|-{3,}|_{3,})\s*$/;
const BLOCKQUOTE_RE = /^(\s*>)+/;

export interface LineClassification {
  hr: number[];               // line numbers that are HRs
  blockquote: number[];       // line numbers that are blockquotes
  fencedBlocks: FencedBlock[]; // fenced code block ranges
}

/**
 * Classify document lines (exported for testing).
 */
export function classifyLines(doc: Text): LineClassification {
  const fencedBlocks = scanFencedBlocks(doc);
  const fencedLines = fencedLineSet(fencedBlocks);
  const hr: number[] = [];
  const blockquote: number[] = [];

  for (let i = 1; i <= doc.lines; i++) {
    if (fencedLines.has(i)) continue;
    const text = doc.line(i).text;
    if (HR_RE.test(text)) {
      hr.push(i);
    } else if (BLOCKQUOTE_RE.test(text)) {
      blockquote.push(i);
    }
  }

  return { hr, blockquote, fencedBlocks };
}

// ---------------------------------------------------------------------------
// Table parsing
// ---------------------------------------------------------------------------
export interface TableData {
  headerCells: string[];
  alignments: Alignment[];
  rows: string[][];
  sourceText: string;
  isFormatted: boolean;
}

export function parseMarkdownTable(lines: string[]): TableData | null {
  if (lines.length < 2) return null;
  const headerCells = parseCells(lines[0]);
  if (headerCells.length === 0) return null;

  // Parse and validate delimiter row
  const delimCells = parseCells(lines[1]);
  if (!delimCells.every((cell) => DELIM_CELL_RE.test(cell.trim()))) return null;
  const alignments: Alignment[] = delimCells.map(parseAlignment);
  while (alignments.length < headerCells.length) alignments.push("left");

  // Parse data rows
  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const cells = parseCells(lines[i]);
    while (cells.length < headerCells.length) cells.push("");
    if (cells.length > headerCells.length) cells.length = headerCells.length;
    rows.push(cells);
  }

  return { headerCells, alignments, rows, sourceText: lines.join("\n"), isFormatted: isTableFormatted(lines) };
}

// ---------------------------------------------------------------------------
// Table widget
// ---------------------------------------------------------------------------
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Render simple inline markdown (bold, italic, code) to HTML, with HTML escaping */
export function renderInlineMarkdown(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

/**
 * Render a table cell to HTML: inline citations ([!math ...], [!source ...],
 * ...) as the edit view draws them outside tables, the text between them with
 * `renderInlineMarkdown`. A citation inside inline code stays literal.
 */
export function renderTableCell(source: string): string {
  const text = withEmDashes(source);
  const codeSpans: Array<[number, number]> = [];
  for (const code of text.matchAll(/`[^`]+`/g)) codeSpans.push([code.index, code.index + code[0].length]);

  // Citations become placeholders first, so emphasis around a citation still
  // pairs up when the whole cell goes through renderInlineMarkdown.
  const citations: string[] = [];
  let withPlaceholders = "";
  let lastIndex = 0;
  for (const m of text.matchAll(new RegExp(INLINE_CITATION_RE.source, "g"))) {
    const from = m.index;
    const to = from + m[0].length;
    const [, type, content] = m;
    if (!content.trim() || codeSpans.some(([cf, ct]) => from < ct && to > cf)) continue;
    withPlaceholders += text.slice(lastIndex, from) + CITATION_START + citations.length + CITATION_END;
    citations.push(type === "math" ? renderInlineMath(content) : renderCitationMarks(type, m[0], content));
    lastIndex = to;
  }
  withPlaceholders += text.slice(lastIndex);
  return renderInlineMarkdown(withPlaceholders).replace(CITATION_PLACEHOLDER_RE, (_, i: string) => citations[Number(i)]);
}

/** Private-use characters around a citation's index in `renderTableCell`.
 * renderInlineMarkdown neither escapes nor matches them. */
const CITATION_START = String.fromCharCode(0xe000);
const CITATION_END = String.fromCharCode(0xe001);
const CITATION_PLACEHOLDER_RE = new RegExp(`${CITATION_START}(\\d+)${CITATION_END}`, "g");

/** The HTML of `InlineMathWidget`. */
function renderInlineMath(latex: string): string {
  let rendered: string;
  try {
    rendered = katex.renderToString(latex, { throwOnError: false });
  } catch {
    rendered = escapeHtml(latex);
  }
  return `<span class="cm-inline-math-widget"><span class="cm-inline-math-badge">math</span><span class="cm-inline-math-rendered">${rendered}</span></span>`;
}

/** The spans the tag, content and bracket marks of a non-math citation make.
 * `source` is the whole match: tag, then content, then "]". */
function renderCitationMarks(type: string, source: string, content: string): string {
  const tagEnd = source.length - 1 - content.length;
  return (
    `<span class="cm-${type}-tag">${escapeHtml(source.slice(0, tagEnd))}</span>` +
    `<span class="cm-${type}-content">${escapeHtml(content)}</span>` +
    `<span class="cm-${type}-bracket">]</span>`
  );
}

function createCheckbox(checked: boolean): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.className = "cm-checkbox-widget";
  input.tabIndex = -1;
  input.setAttribute("aria-label", checked ? "Checked" : "Unchecked");
  return input;
}

export class TableWidget extends WidgetType {
  constructor(
    readonly data: TableData,
    readonly calloutColor: string | null,
  ) {
    super();
  }

  eq(other: TableWidget): boolean {
    return (
      this.data.sourceText === other.data.sourceText &&
      this.calloutColor === other.calloutColor
    );
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "cm-table-widget-wrapper";

    // Apply callout border/background when inside a callout
    if (this.calloutColor) {
      wrapper.style.borderLeft = `3px solid ${this.calloutColor}`;
      wrapper.style.borderRight = `1px solid color-mix(in srgb, ${this.calloutColor} 15%, transparent)`;
      wrapper.style.background = `color-mix(in srgb, ${this.calloutColor} 5%, transparent)`;
      wrapper.style.paddingLeft = "14px";
      wrapper.style.marginLeft = "6px";
    }

    const table = document.createElement("table");
    table.className = "cm-table-widget";

    // Header
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (let i = 0; i < this.data.headerCells.length; i++) {
      const th = document.createElement("th");
      th.style.textAlign = this.data.alignments[i] || "left";
      th.innerHTML = renderTableCell(this.data.headerCells[i]);
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Body
    if (this.data.rows.length > 0) {
      const tbody = document.createElement("tbody");
      const checklist = isChecklist(this.data.rows);
      for (const [rowIndex, row] of this.data.rows.entries()) {
        const tr = document.createElement("tr");
        for (let i = 0; i < row.length; i++) {
          const td = document.createElement("td");
          td.style.textAlign = this.data.alignments[i] || "left";
          const checked = checklist ? checkboxState(row[i]) : null;
          if (checked === null) {
            td.innerHTML = renderTableCell(row[i]);
          } else {
            td.className = "cm-table-checkbox-cell";
            td.dataset.row = String(rowIndex);
            td.dataset.column = String(i);
            td.appendChild(createCheckbox(checked));
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    }

    wrapper.appendChild(table);

    // "Format Table" button when table is not properly formatted
    if (!this.data.isFormatted) {
      const btn = document.createElement("button");
      btn.className = "cm-table-format-btn";
      btn.textContent = "Format Table";
      wrapper.appendChild(btn);
    }

    return wrapper;
  }

  /** Reuses the wrapper, which holds the horizontal scroll position. */
  updateDOM(dom: HTMLElement): boolean {
    const next = this.toDOM();
    dom.style.cssText = next.style.cssText;
    dom.replaceChildren(...next.childNodes);
    return true;
  }

  get estimatedHeight(): number {
    return (this.data.rows.length + 1) * 32;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Inline citation marks (no replace widgets — preserves CM hit-testing)
// ---------------------------------------------------------------------------
const INLINE_CITATION_RE = /\[!(source|example|math|attention)\s+([^\]]+)\]/g;

const sourceTagMark = Decoration.mark({ class: "cm-source-tag" });
const sourceContentMark = Decoration.mark({ class: "cm-source-content" });
const sourceBracketMark = Decoration.mark({ class: "cm-source-bracket" });

const exampleTagMark = Decoration.mark({ class: "cm-example-tag" });
const exampleContentMark = Decoration.mark({ class: "cm-example-content" });
const exampleBracketMark = Decoration.mark({ class: "cm-example-bracket" });

const mathTagMark = Decoration.mark({ class: "cm-math-tag" });
const mathContentMark = Decoration.mark({ class: "cm-math-content" });
const mathBracketMark = Decoration.mark({ class: "cm-math-bracket" });

const attentionTagMark = Decoration.mark({ class: "cm-attention-tag" });
const attentionContentMark = Decoration.mark({ class: "cm-attention-content" });
const attentionBracketMark = Decoration.mark({ class: "cm-attention-bracket" });

const CITATION_MARKS: Record<string, { tag: Decoration; content: Decoration; bracket: Decoration }> = {
  source: { tag: sourceTagMark, content: sourceContentMark, bracket: sourceBracketMark },
  example: { tag: exampleTagMark, content: exampleContentMark, bracket: exampleBracketMark },
  math: { tag: mathTagMark, content: mathContentMark, bracket: mathBracketMark },
  attention: { tag: attentionTagMark, content: attentionContentMark, bracket: attentionBracketMark },
};

// ---------------------------------------------------------------------------
// Inline math widget (renders KaTeX inline, replacing raw LaTeX text)
// ---------------------------------------------------------------------------
class InlineMathWidget extends WidgetType {
  constructor(readonly latex: string) {
    super();
  }

  eq(other: InlineMathWidget): boolean {
    return this.latex === other.latex;
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-inline-math-widget";

    const badge = document.createElement("span");
    badge.className = "cm-inline-math-badge";
    badge.textContent = "math";
    wrapper.appendChild(badge);

    const mathSpan = document.createElement("span");
    mathSpan.className = "cm-inline-math-rendered";
    try {
      katex.render(this.latex, mathSpan, { throwOnError: false });
    } catch {
      mathSpan.textContent = this.latex;
    }
    wrapper.appendChild(mathSpan);

    return wrapper;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

// ---------------------------------------------------------------------------
// HR widget (replaces raw --- with a visual <hr>; cursor-aware)
// ---------------------------------------------------------------------------
class HrWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const hr = document.createElement("hr");
    hr.className = "cm-hr-widget";
    return hr;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Decoration builders
// ---------------------------------------------------------------------------
const bqLineDeco = Decoration.line({ class: "cm-blockquote-line" });
const fencedStartDeco = Decoration.line({ class: "cm-fenced-code cm-fenced-code-start" });
const fencedEndDeco = Decoration.line({ class: "cm-fenced-code cm-fenced-code-end" });
const fencedBodyDeco = Decoration.line({ class: "cm-fenced-code" });
/** Widget that shows a language badge (e.g. "RUST") floated to the right of the fence-start line. */
class CodeLangBadgeWidget extends WidgetType {
  constructor(readonly lang: string) { super(); }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-code-lang-badge";
    span.textContent = this.lang.split(/\s/)[0];
    return span;
  }
  eq(other: CodeLangBadgeWidget) { return this.lang === other.lang; }
}

const inlineCodeMark = Decoration.mark({ class: "cm-inline-code" });
const imageUrlMark = Decoration.mark({ class: "cm-image-url" });
const linkDimMark = Decoration.mark({ class: "cm-link-dim" });
const tableHeaderDeco = Decoration.line({ class: "cm-table-line cm-table-header" });
const tableDelimDeco = Decoration.line({ class: "cm-table-line cm-table-delimiter" });
const tableRowDeco = Decoration.line({ class: "cm-table-line cm-table-row" });
const tableRowEvenDeco = Decoration.line({ class: "cm-table-line cm-table-row cm-table-row-even" });

function buildDecorations(state: EditorState, cls: LineClassification, cursorLine: number, cursorPos: number): DecorationSet {
  const doc = state.doc;
  const builder = new RangeSetBuilder<Decoration>();
  const callouts = scanCallouts(doc);

  // We need to collect all decorations and sort by position since
  // line decos, mark decos from tree walk must be in document order.
  const decos: { from: number; to: number; deco: Decoration }[] = [];

  // Horizontal rules (cursor-aware)
  for (const ln of cls.hr) {
    if (ln === cursorLine) continue;
    const line = doc.line(ln);
    decos.push({ from: line.from, to: line.to, deco: Decoration.replace({ widget: new HrWidget() }) });
  }

  // Blockquotes (not cursor-aware)
  for (const ln of cls.blockquote) {
    const line = doc.line(ln);
    decos.push({ from: line.from, to: line.from, deco: bqLineDeco });
  }

  // Fenced code blocks (not cursor-aware)
  for (const block of cls.fencedBlocks) {
    for (let ln = block.startLine; ln <= block.endLine; ln++) {
      const line = doc.line(ln);
      if (ln === block.startLine) {
        decos.push({ from: line.from, to: line.from, deco: fencedStartDeco });
        // Language badge widget at end of fence-start line
        if (block.lang) {
          decos.push({
            from: line.to,
            to: line.to,
            deco: Decoration.widget({ widget: new CodeLangBadgeWidget(block.lang), side: 1 }),
          });
        }
      } else if (ln === block.endLine) {
        decos.push({ from: line.from, to: line.from, deco: fencedEndDeco });
      } else {
        decos.push({ from: line.from, to: line.from, deco: fencedBodyDeco });
      }
    }
  }

  // Tree walk for inline elements
  // Collect skip ranges for inline source scanning (inline code and link nodes)
  const sourceSkipRanges: [number, number][] = [];
  const tree = syntaxTree(state);
  tree.iterate({
    enter(node) {
      // Inline code — background pill
      if (node.name === "InlineCode") {
        sourceSkipRanges.push([node.from, node.to]);
        decos.push({ from: node.from, to: node.to, deco: inlineCodeMark });
        return false; // don't descend
      }

      // Image — dim URL portion (cursor-aware)
      if (node.name === "Image") {
        const imgLine = doc.lineAt(node.from).number;
        if (imgLine !== cursorLine) {
          // Find the URL part: everything from the `(` after `]` to closing `)`
          const text = state.sliceDoc(node.from, node.to);
          const parenStart = text.indexOf("](");
          if (parenStart >= 0) {
            const urlFrom = node.from + parenStart + 1; // the `(`
            decos.push({ from: urlFrom, to: node.to, deco: imageUrlMark });
          }
        }
        return false;
      }

      // Table — rendered widget when cursor outside, line decos when inside
      if (node.name === "Table") {
        const tableStartLine = doc.lineAt(node.from).number;
        const tableEndLine = doc.lineAt(node.to).number;
        const cursorInTable = cursorLine >= tableStartLine && cursorLine <= tableEndLine;

        if (cursorInTable) {
          // Cursor inside table: show raw markdown with line decorations
          let rowIndex = 0;
          const tableNode = node.node;
          for (let child = tableNode.firstChild; child; child = child.nextSibling) {
            const line = doc.lineAt(child.from);
            if (child.name === "TableHeader") {
              decos.push({ from: line.from, to: line.from, deco: tableHeaderDeco });
            } else if (child.name === "TableDelimiter") {
              decos.push({ from: line.from, to: line.from, deco: tableDelimDeco });
            } else if (child.name === "TableRow") {
              decos.push({ from: line.from, to: line.from, deco: rowIndex % 2 === 1 ? tableRowEvenDeco : tableRowDeco });
              rowIndex++;
            }
          }
        } else {
          // Cursor outside table: replace with rendered HTML table widget
          const lines: string[] = [];
          for (let ln = tableStartLine; ln <= tableEndLine; ln++) {
            lines.push(doc.line(ln).text);
          }
          const tableData = parseMarkdownTable(lines);
          if (tableData) {
            const from = doc.line(tableStartLine).from;
            const to = doc.line(tableEndLine).to;
            const enclosing = callouts.find(
              (c) => from >= c.headerTo && to <= (c.closed ? c.closingLineFrom : c.closingLineTo),
            );
            const calloutColor = enclosing
              ? (CALLOUT_TYPES[enclosing.type]?.color ?? CALLOUT_FALLBACK.color)
              : null;
            decos.push({
              from,
              to,
              deco: Decoration.replace({ widget: new TableWidget(tableData, calloutColor), block: true }),
            });
          }
        }
        return false;
      }

      // Link — dim brackets and URL (cursor-aware)
      if (node.name === "Link") {
        // Track as skip range for inline source scanning (unless it IS an inline source)
        const linkText = state.sliceDoc(node.from, node.to);
        if (!linkText.startsWith("[!source") && !linkText.startsWith("[!example") && !linkText.startsWith("[!math") && !linkText.startsWith("[!attention")) {
          sourceSkipRanges.push([node.from, node.to]);
        }
        const linkLine = doc.lineAt(node.from).number;
        if (linkLine !== cursorLine) {
          const text = state.sliceDoc(node.from, node.to);
          // Dim opening [
          decos.push({ from: node.from, to: node.from + 1, deco: linkDimMark });
          // Find ]( boundary
          const closeBracket = text.indexOf("](");
          if (closeBracket >= 0) {
            // Dim from ] to end )
            const dimFrom = node.from + closeBracket;
            decos.push({ from: dimFrom, to: node.to, deco: linkDimMark });
          }
        }
        return false;
      }
    },
  });

  // Inline citations (cursor-aware per-match, skip fenced code + inline code + links)
  const fencedLines = fencedLineSet(cls.fencedBlocks);
  for (let ln = 1; ln <= doc.lines; ln++) {
    if (fencedLines.has(ln)) continue;
    const line = doc.line(ln);
    const text = line.text;
    INLINE_CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INLINE_CITATION_RE.exec(text)) !== null) {
      const type = m[1];
      const content = m[2];
      if (!content.trim()) continue;
      const matchFrom = line.from + m.index;
      const matchTo = matchFrom + m[0].length;
      // Skip if cursor is inside this specific citation
      if (cursorPos >= matchFrom && cursorPos <= matchTo) continue;
      // Skip if overlapping with inline code or link
      const overlaps = sourceSkipRanges.some(
        ([sf, st]) => matchFrom < st && matchTo > sf,
      );
      if (overlaps) continue;
      // Math: replace entire citation with inline KaTeX widget
      if (type === "math") {
        decos.push({
          from: matchFrom,
          to: matchTo,
          deco: Decoration.replace({ widget: new InlineMathWidget(content) }),
        });
        continue;
      }
      // Other types: mark-based decoration (tag + content + bracket)
      const marks = CITATION_MARKS[type] ?? CITATION_MARKS.source;
      const tagMark = marks.tag;
      const contentMark = marks.content;
      const bracketMark = marks.bracket;
      // [!type  → content start. The match is tag + content + "]"; searching
      // for the content could find it inside the tag ("[!source s]").
      const tagEnd = matchTo - 1 - content.length;
      // Mark [!type  as tag (CSS hides text + shows label via ::after)
      decos.push({ from: matchFrom, to: tagEnd, deco: tagMark });
      // Style the content
      decos.push({ from: tagEnd, to: matchTo - 1, deco: contentMark });
      // Mark closing ] as bracket (dimmed)
      decos.push({ from: matchTo - 1, to: matchTo, deco: bracketMark });
    }
  }

  // RangeSetBuilder requires sorted by (from, startSide). Sort accordingly.
  decos.sort((a, b) =>
    a.from - b.from || a.deco.startSide - b.deco.startSide || a.to - b.to
  );

  for (const d of decos) {
    builder.add(d.from, d.to, d.deco);
  }

  return builder.finish();
}

// ---------------------------------------------------------------------------
// StateField
// ---------------------------------------------------------------------------
interface MarkdownDecoState {
  /** Whether the user has placed the cursor or edited since the file opened.
   * Until then the cursor is only a remembered position, and the element it is
   * in renders like the others instead of showing its source. */
  cursorActive: boolean;
  cls: LineClassification;
  decos: DecorationSet;
}

function markdownDecoState(state: EditorState, cls: LineClassification, cursorActive: boolean): MarkdownDecoState {
  const cursorPos = cursorActive ? state.selection.main.head : -1;
  const cursorLine = cursorActive ? state.doc.lineAt(cursorPos).number : -1;
  return { cursorActive, cls, decos: buildDecorations(state, cls, cursorLine, cursorPos) };
}

/** Marks a checkbox toggled in a rendered table. It does not count as placing
 * the cursor, which would turn the table the remembered cursor is in to source. */
const tableCheckboxToggle = Annotation.define<boolean>();

const markdownDecoField = StateField.define<MarkdownDecoState>({
  create: (state) => markdownDecoState(state, classifyLines(state.doc), false),
  update(value, tr) {
    const cursorActive = value.cursorActive
      || tr.selection !== undefined
      || (tr.docChanged && !tr.annotation(contentSync) && !tr.annotation(tableCheckboxToggle));
    const cursorMoved = cursorActive
      && (!value.cursorActive || tr.state.selection.main.head !== tr.startState.selection.main.head);
    // The parser works in the background on long documents, and its progress
    // arrives in transactions that change neither the text nor the cursor.
    const treeChanged = syntaxTree(tr.state) !== syntaxTree(tr.startState);
    if (!tr.docChanged && !cursorMoved && !treeChanged) return value;
    const cls = tr.docChanged ? classifyLines(tr.state.doc) : value.cls;
    return markdownDecoState(tr.state, cls, cursorActive);
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

// ---------------------------------------------------------------------------
// Table range detection + format helpers
// ---------------------------------------------------------------------------

/** Find the line range of a table containing the given line number. Returns null if not in a table. */
export function findTableRange(doc: Text, lineNum: number): { start: number; end: number } | null {
  if (!doc.line(lineNum).text.trimStart().startsWith("|")) return null;
  let start = lineNum;
  while (start > 1 && doc.line(start - 1).text.trimStart().startsWith("|")) start--;
  let end = lineNum;
  while (end < doc.lines && doc.line(end + 1).text.trimStart().startsWith("|")) end++;
  return { start, end };
}

/** Format the table at the given line range in the editor. */
export function formatTableInView(view: EditorView, range: { start: number; end: number }): boolean {
  const doc = view.state.doc;
  const from = doc.line(range.start).from;
  const to = doc.line(range.end).to;
  const rawText = doc.sliceString(from, to);
  const lines = rawText.split("\n");
  const formatted = formatTable(lines);
  const formattedText = formatted.join("\n");
  if (formattedText !== rawText) {
    view.dispatch({ changes: { from, to, insert: formattedText } });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Format Table click handler (widget button)
// ---------------------------------------------------------------------------
const tableFormatClickHandler = EditorView.domEventHandlers({
  mousedown(event, view) {
    const target = event.target as HTMLElement;
    if (!target.classList.contains("cm-table-format-btn")) return false;
    event.preventDefault();
    event.stopPropagation();
    const pos = view.posAtDOM(target);
    const lineNum = view.state.doc.lineAt(pos).number;
    const range = findTableRange(view.state.doc, lineNum);
    if (range) formatTableInView(view, range);
    return true;
  },
});

// ---------------------------------------------------------------------------
// Table checkbox click handler
// ---------------------------------------------------------------------------
function tableCheckboxCell(event: Event): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>(".cm-table-checkbox-cell") : null;
}

/** The last checked and unchecked symbols that toggles replaced in each editor.
 * Checking the only ◻ of a file removes it from the text; unchecking brings it
 * back from here. */
const replacedSymbols = new WeakMap<EditorView, Map<boolean, string>>();

function toggleTableCheckbox(view: EditorView, cell: HTMLElement): void {
  const { state } = view;
  if (state.readOnly) return;
  const pos = view.posAtDOM(cell);
  const tables: { from: number; to: number }[] = [];
  state.field(markdownDecoField).decos.between(pos, pos, (from, to, deco) => {
    if (deco.spec.widget instanceof TableWidget) tables.push({ from, to });
  });
  if (tables.length === 0) return;
  const { from, to } = tables[0];

  // The header and the delimiter row come before the first body row.
  const line = state.doc.line(state.doc.lineAt(from).number + 2 + Number(cell.dataset.row));
  const source = parseCellRanges(line.text)[Number(cell.dataset.column)];
  if (!source) return;
  const checked = checkboxState(source.text);
  if (checked === null) return;
  const replaced = replacedSymbols.get(view) ?? new Map<boolean, string>();
  const insert = toggledCheckbox(source.text, [state.sliceDoc(from, to), state.doc.toString(), replaced.get(!checked) ?? ""]);
  if (insert === null) return;
  replacedSymbols.set(view, replaced.set(checked, source.text));
  const start = line.from + source.from;
  view.dispatch({
    changes: { from: start, to: start + source.text.length, insert },
    annotations: tableCheckboxToggle.of(true),
    userEvent: "input.toggle",
  });
}

/** The whole cell is the target: a click that just misses the box would
 * otherwise place the cursor and turn the table to source. */
const tableCheckboxClickHandler = EditorView.domEventHandlers({
  mousedown(event, view) {
    const cell = tableCheckboxCell(event);
    if (!cell || event.button !== 0 || event.ctrlKey) return false;
    event.preventDefault();
    toggleTableCheckbox(view, cell);
    return true;
  },
  // The document decides the state, not the browser's own toggle.
  click(event) {
    if (!tableCheckboxCell(event)) return false;
    event.preventDefault();
    return true;
  },
});

// Table context menu removed — consolidated into cmContextMenu.ts

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
export function markdownDecorations(): Extension {
  return [markdownDecoField, tableFormatClickHandler, tableCheckboxClickHandler];
}
