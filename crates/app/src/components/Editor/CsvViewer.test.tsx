import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup, fireEvent } from "@testing-library/react";

// Module-level Papa.parse mock so tests can control completion timing.
const parseCalls: Array<{ input: string; opts: any }> = [];
let pendingComplete: ((result: { data: string[][] }) => void) | null = null;
let pendingError: ((err: Error) => void) | null = null;

vi.mock("papaparse", () => ({
  default: {
    parse: (input: string, opts: any) => {
      parseCalls.push({ input, opts });
      pendingComplete = opts.complete;
      pendingError = opts.error;
    },
  },
}));

// Mock @tanstack/react-virtual so rows render without a real scroll container.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 28,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({
        key: i,
        index: i,
        start: i * 28,
      })),
  }),
}));

const mockApi = {
  readCsvFile: vi.fn(),
};

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("../../stores/uiStore", () => ({
  useUIStore: (selector: any) => selector({ tabReloadKeys: new Map<string, number>() }),
  THEME_BASE: { light: "light", dark: "dark", system: "dark" },
}));

import { CsvViewer, _clearCsvCache } from "./CsvViewer";

function resolveParse(rows: string[][]) {
  const cb = pendingComplete;
  pendingComplete = null;
  if (cb) cb({ data: rows });
}

function rejectParse(message: string) {
  const cb = pendingError;
  pendingError = null;
  if (cb) cb(new Error(message));
}

beforeEach(() => {
  parseCalls.length = 0;
  pendingComplete = null;
  pendingError = null;
  vi.clearAllMocks();
  _clearCsvCache();
});

afterEach(() => {
  cleanup();
});

describe("CsvViewer", () => {
  it("shows a loading placeholder before the fetch resolves", async () => {
    mockApi.readCsvFile.mockReturnValue(new Promise(() => {})); // never resolves
    render(<CsvViewer path="data.csv" />);
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("renders the raw content in Text view after fetch", async () => {
    mockApi.readCsvFile.mockResolvedValue({ path: "data.csv", body: "a,b\n1,2\n", binary: false });
    render(<CsvViewer path="data.csv" />);
    await screen.findByText((_, node) => node?.textContent === "a,b\n1,2\n");
    expect(screen.getByRole("tab", { name: "Text" }).getAttribute("aria-selected")).toBe("true");
  });

  it("renders a placeholder with the error message when the file is too large", async () => {
    mockApi.readCsvFile.mockRejectedValue(
      new Error("CSV_FILE_TOO_LARGE: CSV too large (75.0 MB). Maximum supported size is 50 MB. Open the file in an external application."),
    );
    render(<CsvViewer path="huge.csv" />);
    await screen.findByText(/CSV too large \(75\.0 MB\)/);
    // Tag prefix must be stripped before display.
    expect(screen.queryByText(/CSV_FILE_TOO_LARGE:/)).toBeNull();
  });

  it("renders the binary placeholder for non-UTF-8 files", async () => {
    mockApi.readCsvFile.mockResolvedValue({ path: "blob.csv", body: "", binary: true });
    render(<CsvViewer path="blob.csv" />);
    await screen.findByText(/Binary file/);
  });

  it("kicks off a parse when the user toggles to Data view, once", async () => {
    
    mockApi.readCsvFile.mockResolvedValue({ path: "d.csv", body: "a,b\n1,2\n3,4\n", binary: false });
    render(<CsvViewer path="d.csv" />);
    await screen.findByRole("tab", { name: "Text" });

    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    expect(parseCalls.length).toBe(1);
    expect(parseCalls[0].opts.worker).toBe(true);

    await act(async () => resolveParse([["a", "b"], ["1", "2"], ["3", "4"]]));

    expect(screen.getByRole("columnheader", { name: /a/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /b/ })).toBeTruthy();
  });

  it("caches parse results across Text ↔ Data toggles within a session", async () => {
    
    mockApi.readCsvFile.mockResolvedValue({ path: "d.csv", body: "a,b\n1,2\n", binary: false });
    render(<CsvViewer path="d.csv" />);
    await screen.findByRole("tab", { name: /Data/ });

    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    await act(async () => resolveParse([["a", "b"], ["1", "2"]]));
    expect(parseCalls.length).toBe(1);

    fireEvent.click(screen.getByRole("tab", { name: "Text" }));
    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));

    expect(parseCalls.length).toBe(1);
  });

  it("does not warn when the component unmounts mid-parse", async () => {
    
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockApi.readCsvFile.mockResolvedValue({ path: "d.csv", body: "a\n1\n", binary: false });
    const { unmount } = render(<CsvViewer path="d.csv" />);
    await screen.findByRole("tab", { name: /Data/ });
    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    expect(parseCalls.length).toBe(1);

    unmount();
    // Worker eventually completes. This must not trigger a React state-update warning.
    await act(async () => resolveParse([["a"], ["1"]]));

    expect(errorSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("unmounted component"),
      expect.anything(),
    );
    errorSpy.mockRestore();
  });

  it("surfaces parse errors with a Back-to-Text recovery button", async () => {
    
    mockApi.readCsvFile.mockResolvedValue({ path: "d.csv", body: "garbage", binary: false });
    render(<CsvViewer path="d.csv" />);
    await screen.findByRole("tab", { name: /Data/ });
    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    await act(async () => rejectParse("unexpected delimiter"));

    expect(screen.getByRole("alert").textContent).toMatch(/unexpected delimiter/);
    fireEvent.click(screen.getByRole("button", { name: "Back to Text" }));
    expect(screen.getByRole("tab", { name: "Text" }).getAttribute("aria-selected")).toBe("true");
  });

  it("renders ragged rows with blank padding cells", async () => {
    
    mockApi.readCsvFile.mockResolvedValue({ path: "r.csv", body: "a,b,c\n1,2\n", binary: false });
    render(<CsvViewer path="r.csv" />);
    await screen.findByRole("tab", { name: /Data/ });
    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    await act(async () => resolveParse([["a", "b", "c"], ["1", "2"]]));

    const cells = screen.getAllByRole("cell");
    // 1 data row × 3 padded columns
    expect(cells).toHaveLength(3);
    expect(cells[0].textContent).toBe("1");
    expect(cells[1].textContent).toBe("2");
    expect(cells[2].textContent).toBe("");
  });

  it("discards a stale parse callback when path changes mid-parse", async () => {
    mockApi.readCsvFile.mockResolvedValue({ path: "a.csv", body: "a\n1\n", binary: false });
    const { rerender } = render(<CsvViewer path="a.csv" />);
    await screen.findByRole("tab", { name: /Data/ });
    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    // Capture the stale complete callback but do not fire it yet.
    const stale = pendingComplete;
    pendingComplete = null;

    // Switch to a different path while the parse is "in flight". This increments
    // the run token; the stale callback must no-op.
    mockApi.readCsvFile.mockResolvedValue({ path: "b.csv", body: "x\n9\n", binary: false });
    rerender(<CsvViewer path="b.csv" />);
    await screen.findByText((_, n) => n?.textContent === "x\n9\n");

    await act(async () => {
      if (stale) stale({ data: [["STALE"], ["9000"]] });
    });

    // New component remains on Text view with new content; stale parse did not
    // corrupt state or leak the stale rows into the new path's display.
    expect(screen.getByRole("tab", { name: "Text" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("STALE")).toBeNull();
  });

  it("flips the first-row-is-header toggle without re-parsing", async () => {
    
    mockApi.readCsvFile.mockResolvedValue({ path: "h.csv", body: "x,y\n1,2\n", binary: false });
    render(<CsvViewer path="h.csv" />);
    await screen.findByRole("tab", { name: /Data/ });
    fireEvent.click(screen.getByRole("tab", { name: /Data/ }));
    await act(async () => resolveParse([["x", "y"], ["1", "2"]]));

    expect(screen.getByRole("columnheader", { name: /x/ })).toBeTruthy();

    const toggle = screen.getByRole("checkbox", { name: /Treat first row as header/ });
    fireEvent.click(toggle);

    expect(screen.getByRole("columnheader", { name: /Col 1/ })).toBeTruthy();
    // Parse call count unchanged by the toggle.
    expect(parseCalls.length).toBe(1);
  });
});
