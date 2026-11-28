import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

// Pass-through virtualizer so tests can assert against rendered DOM rows.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 28,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ key: i, index: i, start: i * 28 })),
  }),
}));

import { CsvDataTable } from "./CsvDataTable";

function rows(rowCount: number, cols: number): string[][] {
  return Array.from({ length: rowCount }, (_, r) =>
    Array.from({ length: cols }, (_, c) => `r${r}c${c}`),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("CsvDataTable", () => {
  it("renders headers from row 0 when treatFirstRowAsHeader is true", () => {
    render(
      <CsvDataTable
        rawRows={[["name", "value"], ["foo", "1"]]}
        treatFirstRowAsHeader
      />,
    );
    expect(screen.getByRole("columnheader", { name: /name/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /value/ })).toBeTruthy();
  });

  it("uses numeric headers when treatFirstRowAsHeader is false", () => {
    render(
      <CsvDataTable
        rawRows={[["foo", "1"], ["bar", "2"]]}
        treatFirstRowAsHeader={false}
      />,
    );
    expect(screen.getByRole("columnheader", { name: /Col 1/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Col 2/ })).toBeTruthy();
  });

  it("cycles sort asc → desc → none on repeated header clicks", () => {
    const data = [
      ["letter", "num"],
      ["b", "2"],
      ["a", "1"],
      ["c", "3"],
    ];
    render(<CsvDataTable rawRows={data} treatFirstRowAsHeader />);

    const letterHeader = screen.getByRole("button", { name: "letter" });
    fireEvent.click(letterHeader);
    // After asc sort: a, b, c
    expect(screen.getAllByRole("row")[1].textContent).toContain("a");

    fireEvent.click(letterHeader);
    // desc: c, b, a
    expect(screen.getAllByRole("row")[1].textContent).toContain("c");

    fireEvent.click(letterHeader);
    // Third click clears sort — original insertion order restored
    expect(screen.getAllByRole("row")[1].textContent).toContain("b");
  });

  it("clicking a different column starts fresh asc cycle", () => {
    const data = [
      ["letter", "num"],
      ["b", "3"],
      ["a", "1"],
      ["c", "2"],
    ];
    render(<CsvDataTable rawRows={data} treatFirstRowAsHeader />);

    fireEvent.click(screen.getByRole("button", { name: "letter" }));
    fireEvent.click(screen.getByRole("button", { name: "num" }));
    // Now sorted ascending by `num` → 1, 2, 3
    const rowsRendered = screen.getAllByRole("row");
    expect(rowsRendered[1].textContent).toContain("1");
    expect(rowsRendered[2].textContent).toContain("2");
    expect(rowsRendered[3].textContent).toContain("3");
  });

  it("filters rows via a debounced column filter", () => {
    render(
      <CsvDataTable
        rawRows={[["name", "num"], ["alpha", "1"], ["beta", "2"], ["gamma", "3"]]}
        treatFirstRowAsHeader
      />,
    );

    const filter = screen.getByLabelText(/Filter name/);
    fireEvent.change(filter, { target: { value: "al" } });

    // Before debounce window elapses, all rows still render.
    expect(screen.getAllByRole("row").length).toBe(4); // header + 3

    act(() => {
      vi.advanceTimersByTime(200);
    });

    // After debounce: only the header row + "alpha" remain.
    const afterRows = screen.getAllByRole("row");
    expect(afterRows.length).toBe(2);
    expect(afterRows[1].textContent).toContain("alpha");
  });

  it("shows the empty-file placeholder when rows is []", () => {
    render(<CsvDataTable rawRows={[]} treatFirstRowAsHeader />);
    expect(screen.getByRole("status").textContent).toMatch(/Empty file/);
  });

  it("shows the no-data-rows placeholder when only a header row is present", () => {
    render(<CsvDataTable rawRows={[["a", "b"]]} treatFirstRowAsHeader />);
    expect(screen.getByRole("status").textContent).toMatch(/No data rows/);
  });

  it("renders many rows via the virtualizer without throwing", () => {
    render(<CsvDataTable rawRows={[["h1", "h2"], ...rows(500, 2)]} treatFirstRowAsHeader />);
    // Headers plus 500 data rows.
    expect(screen.getAllByRole("row").length).toBe(501);
  });
});
