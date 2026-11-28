/** Pure helpers for the CSV data view.
 *
 * Kept free of React and PapaParse imports so sort / filter / header-derivation
 * logic is trivially unit-testable. See `csvTableState.test.ts`.
 */

export interface ParsedCsv {
  /** Raw rows as returned by PapaParse with `header: false`. Row 0 may or may
   * not be a real header; the consumer chooses via `treatFirstRowAsHeader`. */
  rows: string[][];
}

export interface HeaderResult {
  headers: string[];
  dataRows: string[][];
}

export function deriveHeaders(rows: string[][], treatFirstRowAsHeader: boolean): HeaderResult {
  if (rows.length === 0) return { headers: [], dataRows: [] };
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (treatFirstRowAsHeader) {
    return {
      headers: padRow(rows[0] ?? [], maxCols),
      dataRows: rows.slice(1).map((r) => padRow(r, maxCols)),
    };
  }
  return {
    headers: Array.from({ length: maxCols }, (_, i) => `Col ${i + 1}`),
    dataRows: rows.map((r) => padRow(r, maxCols)),
  };
}

function padRow(row: string[], len: number): string[] {
  if (row.length === len) return row;
  if (row.length > len) return row.slice(0, len);
  return [...row, ...Array(len - row.length).fill("")];
}

/** AND-semantics: a row passes if every active filter matches (case-insensitive
 * substring). Empty filter strings are ignored. */
export function applyFilters(rows: string[][], filters: Record<number, string>): string[][] {
  const active = Object.entries(filters)
    .map(([k, v]) => [Number(k), v.trim().toLowerCase()] as const)
    .filter(([, v]) => v.length > 0);
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every(([col, needle]) => (row[col] ?? "").toLowerCase().includes(needle)),
  );
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** Stable sort via `Array.prototype.sort` (stable since ES2019). `null` direction
 * returns the input unchanged so the caller can cycle `null → asc → desc → null`. */
export function applySort(
  rows: string[][],
  column: number | null,
  direction: "asc" | "desc" | null,
): string[][] {
  if (column === null || direction === null) return rows;
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => sign * NATURAL_COLLATOR.compare(a[column] ?? "", b[column] ?? ""));
}
