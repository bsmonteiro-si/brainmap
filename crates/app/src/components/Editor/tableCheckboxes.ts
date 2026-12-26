/**
 * Checkbox cells in markdown tables: a cell whose whole text is a box, either
 * `[ ]`/`[x]` or a symbol such as ◻ and ✅. GFM has no task cells, so the box
 * is plain text and toggling it replaces that text.
 */
const BRACKET_RE = /^\[([ xX]?)\]$/;
const CHECKED_SYMBOL = "[✅☑]\\u{FE0F}?";
const UNCHECKED_SYMBOL = "[◻☐⬜□▢🔲]\\u{FE0F}?";
const CHECKED_RE = new RegExp(`^${CHECKED_SYMBOL}$`, "u");
const UNCHECKED_RE = new RegExp(`^${UNCHECKED_SYMBOL}$`, "u");
/** Marks that make a table a yes/no comparison instead of a checklist. */
const NEGATIVE_RE = /^[❌❎✗✘✖]\u{FE0F}?$/u;

/** Whether the box in `cell` is checked, or null when the cell is not a box. */
export function checkboxState(cell: string): boolean | null {
  const bracket = cell.match(BRACKET_RE);
  if (bracket) return bracket[1].toLowerCase() === "x";
  if (CHECKED_RE.test(cell)) return true;
  if (UNCHECKED_RE.test(cell)) return false;
  return null;
}

/** Whether the boxes of a table with these body rows can be toggled. */
export function isChecklist(rows: string[][]): boolean {
  return !rows.some((row) => row.some((cell) => NEGATIVE_RE.test(cell)));
}

/**
 * The text that replaces `cell` when its box is toggled, or null when it is not
 * a box. A symbol becomes the opposite symbol already in use in the first of
 * `contexts` that has one (the table, the document, then the symbols replaced
 * before), so a file keeps its own pair, whatever it is.
 */
export function toggledCheckbox(cell: string, contexts: string[]): string | null {
  const checked = checkboxState(cell);
  if (checked === null) return null;
  if (BRACKET_RE.test(cell)) return checked ? "[ ]" : "[x]";
  const opposite = new RegExp(checked ? UNCHECKED_SYMBOL : CHECKED_SYMBOL, "u");
  for (const context of contexts) {
    const found = context.match(opposite);
    if (found) return found[0];
  }
  if (checked) return cell.startsWith("☑") ? "☐" : "⬜";
  return cell.startsWith("☐") ? "☑" : "✅";
}
