import { describe, it, expect } from "vitest";
import { applyFilters, applySort, deriveHeaders } from "./csvTableState";

describe("deriveHeaders", () => {
  it("returns empty arrays for empty input", () => {
    const { headers, dataRows } = deriveHeaders([], true);
    expect(headers).toEqual([]);
    expect(dataRows).toEqual([]);
  });

  it("treats row 0 as header when flag is true", () => {
    const { headers, dataRows } = deriveHeaders(
      [["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]],
      true,
    );
    expect(headers).toEqual(["a", "b", "c"]);
    expect(dataRows).toEqual([["1", "2", "3"], ["4", "5", "6"]]);
  });

  it("generates numeric headers when flag is false", () => {
    const { headers, dataRows } = deriveHeaders(
      [["a", "b"], ["1", "2"]],
      false,
    );
    expect(headers).toEqual(["Col 1", "Col 2"]);
    expect(dataRows).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("pads short rows to the max column count", () => {
    const { headers, dataRows } = deriveHeaders(
      [["a", "b", "c"], ["1", "2"], ["4", "5", "6", "7"]],
      true,
    );
    expect(headers).toEqual(["a", "b", "c", ""]);
    expect(dataRows).toEqual([
      ["1", "2", "", ""],
      ["4", "5", "6", "7"],
    ]);
  });
});

describe("applyFilters", () => {
  const rows = [
    ["alpha", "100"],
    ["beta", "200"],
    ["gamma", "300"],
  ];

  it("returns rows unchanged when no filters are active", () => {
    expect(applyFilters(rows, {})).toEqual(rows);
    expect(applyFilters(rows, { 0: "", 1: "   " })).toEqual(rows);
  });

  it("matches substring case-insensitively", () => {
    expect(applyFilters(rows, { 0: "AL" })).toEqual([["alpha", "100"]]);
  });

  it("combines filters with AND semantics", () => {
    expect(applyFilters(rows, { 0: "a", 1: "3" })).toEqual([["gamma", "300"]]);
  });

  it("tolerates missing cells", () => {
    const ragged = [["alpha"], ["beta", "200"]];
    expect(applyFilters(ragged, { 1: "2" })).toEqual([["beta", "200"]]);
  });
});

describe("applySort", () => {
  const rows = [
    ["banana", "10"],
    ["apple", "2"],
    ["cherry", "100"],
  ];

  it("returns input unchanged when column or direction is null", () => {
    expect(applySort(rows, null, "asc")).toBe(rows);
    expect(applySort(rows, 0, null)).toBe(rows);
  });

  it("sorts alphabetic column ascending", () => {
    expect(applySort(rows, 0, "asc").map((r) => r[0])).toEqual(["apple", "banana", "cherry"]);
  });

  it("sorts alphabetic column descending", () => {
    expect(applySort(rows, 0, "desc").map((r) => r[0])).toEqual(["cherry", "banana", "apple"]);
  });

  it("sorts numeric-like strings naturally (2 < 10 < 100)", () => {
    expect(applySort(rows, 1, "asc").map((r) => r[1])).toEqual(["2", "10", "100"]);
  });

  it("does not mutate the input array", () => {
    const original = [...rows];
    applySort(rows, 0, "asc");
    expect(rows).toEqual(original);
  });
});
