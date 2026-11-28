import { useMemo, useRef, useState, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { applyFilters, applySort, deriveHeaders, type HeaderResult } from "./csvTableState";

interface Props {
  rawRows: string[][];
  treatFirstRowAsHeader: boolean;
}

const COLUMN_WIDTH_PX = 180;
const ROW_HEIGHT_PX = 28;
/** 150 ms because filtering is in-memory; SearchPanel uses 300 ms because it
 * round-trips to the FTS5 index via IPC. */
const FILTER_DEBOUNCE_MS = 150;

type SortDirection = "asc" | "desc" | null;

export function CsvDataTable({ rawRows, treatFirstRowAsHeader }: Props) {
  const { headers, dataRows }: HeaderResult = useMemo(
    () => deriveHeaders(rawRows, treatFirstRowAsHeader),
    [rawRows, treatFirstRowAsHeader],
  );

  const [sortColumn, setSortColumn] = useState<number | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [filterInputs, setFilterInputs] = useState<Record<number, string>>({});
  const [debouncedFilters, setDebouncedFilters] = useState<Record<number, string>>({});

  useEffect(() => {
    const h = window.setTimeout(() => setDebouncedFilters(filterInputs), FILTER_DEBOUNCE_MS);
    return () => window.clearTimeout(h);
  }, [filterInputs]);

  const filteredRows = useMemo(
    () => applyFilters(dataRows, debouncedFilters),
    [dataRows, debouncedFilters],
  );
  const displayRows = useMemo(
    () => applySort(filteredRows, sortColumn, sortDirection),
    [filteredRows, sortColumn, sortDirection],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: 10,
  });

  const cycleSort = (col: number) => {
    // Clicking a different column starts a fresh asc cycle; clicking the current
    // sorted column cycles asc → desc → none.
    if (sortColumn !== col) {
      setSortColumn(col);
      setSortDirection("asc");
      return;
    }
    if (sortDirection === "asc") {
      setSortDirection("desc");
      return;
    }
    setSortColumn(null);
    setSortDirection(null);
  };

  if (headers.length === 0) {
    return (
      <div className="csv-viewer-placeholder" role="status">
        Empty file
      </div>
    );
  }

  const totalWidth = headers.length * COLUMN_WIDTH_PX;

  return (
    <div className="csv-viewer-data" ref={scrollRef}>
      <div className="csv-viewer-table" style={{ width: totalWidth, minWidth: "100%" }}>
        <div className="csv-viewer-header" role="row">
          {headers.map((header, col) => {
            const isSorted = sortColumn === col;
            const arrow = isSorted ? (sortDirection === "asc" ? " ▲" : sortDirection === "desc" ? " ▼" : "") : "";
            return (
              <div
                key={col}
                className="csv-viewer-header-cell"
                role="columnheader"
                style={{ width: COLUMN_WIDTH_PX }}
              >
                <button
                  type="button"
                  className="csv-viewer-header-button"
                  onClick={() => cycleSort(col)}
                  title={`Sort by ${header}`}
                >
                  <span className="csv-viewer-header-label">{header || `Col ${col + 1}`}</span>
                  <span className="csv-viewer-header-arrow">{arrow}</span>
                </button>
                <input
                  type="text"
                  className="csv-viewer-filter-input"
                  placeholder="Filter…"
                  aria-label={`Filter ${header}`}
                  value={filterInputs[col] ?? ""}
                  onChange={(e) =>
                    setFilterInputs((prev) => ({ ...prev, [col]: e.target.value }))
                  }
                />
              </div>
            );
          })}
        </div>
        {displayRows.length === 0 ? (
          <div className="csv-viewer-placeholder" role="status">
            {dataRows.length === 0 ? "No data rows" : "No rows match the current filter"}
          </div>
        ) : (
          <div
            className="csv-viewer-rows"
            style={{ height: virtualizer.getTotalSize(), position: "relative" }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row = displayRows[virtualRow.index];
              return (
                <div
                  key={virtualRow.key}
                  className="csv-viewer-row"
                  role="row"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: totalWidth,
                    height: ROW_HEIGHT_PX,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  {headers.map((_, col) => {
                    const cell = row[col] ?? "";
                    return (
                      <div
                        key={col}
                        className="csv-viewer-cell"
                        role="cell"
                        style={{ width: COLUMN_WIDTH_PX }}
                        title={cell}
                      >
                        {cell}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
