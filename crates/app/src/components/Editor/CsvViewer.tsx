import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import Papa from "papaparse";
import { getAPI } from "../../api/bridge";
import { log } from "../../utils/logger";
import {
  extractCsvFileErrorMessage,
  isCsvFileTooLargeError,
  isPlainFileTooLargeError,
  extractPlainFileErrorMessage,
} from "../../api/errors";
import { PlainFileErrorPlaceholder } from "./PlainFileErrorPlaceholder";
import { CsvDataTable } from "./CsvDataTable";
import type { ParsedCsv } from "./csvTableState";
import { useUIStore } from "../../stores/uiStore";

interface Props {
  path: string;
}

type ParseState = "idle" | "parsing" | "ready" | "error";

/** Module-level LRU cache of parsed CSVs, keyed by path. Persists across tab
 * switches and even tab close+reopen within the same workspace session. Cleared
 * on workspace close via `_clearCsvCache`. Capped at 3 entries so the heap does
 * not grow unbounded; parsing a 50 MB CSV can use ~600 MB and holding more than
 * a few is unrealistic. */
const parsedCache = new Map<string, ParsedCsv>();
const CACHE_LIMIT = 3;

function setCached(path: string, parsed: ParsedCsv): void {
  parsedCache.delete(path);
  parsedCache.set(path, parsed);
  while (parsedCache.size > CACHE_LIMIT) {
    const oldest = parsedCache.keys().next().value;
    if (oldest === undefined) break;
    parsedCache.delete(oldest);
  }
}

export function _clearCsvCache(): void {
  parsedCache.clear();
}

export function _invalidateCsvCache(path: string): void {
  parsedCache.delete(path);
}

export function CsvViewer({ path }: Props) {
  const reloadKey = useUIStore((s) => s.tabReloadKeys.get(path) ?? 0);

  const [rawContent, setRawContent] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [isBinary, setIsBinary] = useState(false);
  const [viewMode, setViewMode] = useState<"text" | "data">("text");
  const [treatFirstRowAsHeader, setTreatFirstRowAsHeader] = useState(true);
  const [parseState, setParseState] = useState<ParseState>("idle");
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [showSpinner, setShowSpinner] = useState(false);

  /** Monotonic run token. Incremented on every fetch or parse. Each async
   * callback captures the token value at invocation time and bails if the
   * current token has moved on — avoids a stale PapaParse complete callback
   * from writing to the component state on a new path or polluting the cache. */
  const runTokenRef = useRef(0);
  const fetchTokenRef = useRef(0);

  useEffect(() => {
    fetchTokenRef.current += 1;
    const myToken = fetchTokenRef.current;
    // Bump the parse token too so any in-flight parse from a prior mount/path
    // becomes stale before its complete callback fires.
    runTokenRef.current += 1;

    setRawContent(null);
    setReadError(null);
    setIsBinary(false);
    setViewMode("text");
    setParseState("idle");
    setParsed(null);
    setParseError(null);

    // External-change bump: invalidate cache so a reload re-parses.
    if (reloadKey > 0) _invalidateCsvCache(path);

    getAPI()
      .then((api) => api.readCsvFile(path))
      .then((file) => {
        if (fetchTokenRef.current !== myToken) return;
        if (file.binary) {
          setIsBinary(true);
          return;
        }
        setRawContent(file.body);
      })
      .catch((e) => {
        if (fetchTokenRef.current !== myToken) return;
        if (isCsvFileTooLargeError(e)) {
          log.warn("csv::viewer", "csv too large", { path, error: String(e) });
          setReadError(extractCsvFileErrorMessage(e));
        } else if (isPlainFileTooLargeError(e)) {
          // Defensive: the plain-file cap should not apply here, but surface it
          // cleanly if some misroute sends us through the other handler.
          setReadError(extractPlainFileErrorMessage(e));
        } else {
          log.error("csv::viewer", "failed to read csv", { path, error: String(e) });
          setReadError(e instanceof Error ? e.message : String(e));
        }
      });

    return () => {
      // Invalidate in-flight fetch AND parse callbacks so nothing from this
      // mount survives a re-render or unmount.
      fetchTokenRef.current += 1;
      runTokenRef.current += 1;
    };
  }, [path, reloadKey]);

  const handleToggleData = () => {
    setViewMode("data");
    if (rawContent === null) return;
    const cached = parsedCache.get(path);
    if (cached) {
      setParsed(cached);
      setParseState("ready");
      return;
    }
    if (parseState === "parsing") return;
    runTokenRef.current += 1;
    const parseToken = runTokenRef.current;
    const parsePath = path;
    setParseState("parsing");
    setParsed(null);
    setParseError(null);
    setShowSpinner(false);
    const spinnerTimer = window.setTimeout(() => setShowSpinner(true), 300);

    /* PapaParse's `worker: true` owns the Worker internally — the handle is not
     * exposed to the caller, so cancellation on unmount gates state updates via
     * the run token but does not terminate the worker. For bounded file sizes
     * (50 MB cap) the worker exits within ~15s and the thread is reclaimed.
     * See `.claude/reviews/plans/csv-viewer.md` Risks for rationale. */
    Papa.parse<string[]>(rawContent, {
      worker: true,
      header: false,
      dynamicTyping: false,
      skipEmptyLines: "greedy",
      complete: (result) => {
        window.clearTimeout(spinnerTimer);
        if (runTokenRef.current !== parseToken) return;
        const parsedCsv: ParsedCsv = { rows: result.data as string[][] };
        setCached(parsePath, parsedCsv);
        setParsed(parsedCsv);
        setParseState("ready");
        setShowSpinner(false);
      },
      error: (err: Error) => {
        window.clearTimeout(spinnerTimer);
        if (runTokenRef.current !== parseToken) return;
        log.error("csv::viewer", "parse failed", { path: parsePath, error: String(err) });
        setParseError(err.message);
        setParseState("error");
        setShowSpinner(false);
      },
    });
  };

  // Size-cap rejection: reuse the plain-file placeholder for visual consistency.
  if (readError) {
    return <PlainFileErrorPlaceholder path={path} message={readError} />;
  }

  if (isBinary) {
    return (
      <div className="csv-viewer-container">
        <div className="csv-viewer-placeholder" role="alert">
          Binary file — cannot parse as CSV. Open this file in an external application.
        </div>
      </div>
    );
  }

  if (rawContent === null) {
    return (
      <div className="csv-viewer-container">
        <div className="csv-viewer-placeholder" role="status">Loading…</div>
      </div>
    );
  }

  return (
    <div className="csv-viewer-container">
      <div className="csv-viewer-toolbar">
        <div className="csv-viewer-mode-toggle" role="tablist">
          <button
            type="button"
            role="tab"
            className={`csv-viewer-mode-btn${viewMode === "text" ? " csv-viewer-mode-btn--active" : ""}`}
            aria-selected={viewMode === "text"}
            onClick={() => setViewMode("text")}
          >
            Text
          </button>
          <button
            type="button"
            role="tab"
            className={`csv-viewer-mode-btn${viewMode === "data" ? " csv-viewer-mode-btn--active" : ""}`}
            aria-selected={viewMode === "data"}
            onClick={handleToggleData}
            disabled={parseState === "parsing"}
          >
            Data{parseState === "parsing" && showSpinner ? "…" : ""}
          </button>
        </div>
        {viewMode === "data" && parseState === "ready" && (
          <label className="csv-viewer-header-toggle">
            <input
              type="checkbox"
              checked={treatFirstRowAsHeader}
              onChange={(e) => setTreatFirstRowAsHeader(e.target.checked)}
            />
            <span>Treat first row as header</span>
          </label>
        )}
      </div>
      {viewMode === "text" ? (
        <pre className="csv-viewer-text">{rawContent}</pre>
      ) : parseState === "parsing" ? (
        <div className="csv-viewer-placeholder" role="status">
          Parsing CSV{showSpinner ? "…" : ""}
        </div>
      ) : parseState === "error" ? (
        <div className="csv-viewer-error" role="alert">
          <p>Failed to parse CSV: {parseError}</p>
          <button type="button" onClick={() => setViewMode("text")}>Back to Text</button>
        </div>
      ) : parsed ? (
        <CsvViewerErrorBoundary onReset={() => setViewMode("text")}>
          <CsvDataTable rawRows={parsed.rows} treatFirstRowAsHeader={treatFirstRowAsHeader} />
        </CsvViewerErrorBoundary>
      ) : null}
    </div>
  );
}

class CsvViewerErrorBoundary extends Component<
  { children: ReactNode; onReset: () => void },
  { hasError: boolean; message: string | null }
> {
  state = { hasError: false, message: null as string | null };

  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }

  componentDidCatch(error: Error) {
    log.error("csv::viewer::boundary", "render error", { error: String(error) });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="csv-viewer-error" role="alert">
          <p>Failed to render table: {this.state.message}</p>
          <button type="button" onClick={this.props.onReset}>Back to Text</button>
        </div>
      );
    }
    return this.props.children;
  }
}
