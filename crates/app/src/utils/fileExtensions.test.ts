import { describe, it, expect } from "vitest";
import { isTexFile } from "./fileExtensions";

describe("isTexFile", () => {
  it("accepts .tex in any case", () => {
    expect(isTexFile("book/main.tex")).toBe(true);
    expect(isTexFile("MAIN.TEX")).toBe(true);
    expect(isTexFile("my.file.v2.tex")).toBe(true);
  });

  it("rejects other files and a file named only .tex", () => {
    expect(isTexFile("notes.txt")).toBe(false);
    expect(isTexFile("main.tex.bak")).toBe(false);
    expect(isTexFile("latex")).toBe(false);
    expect(isTexFile(".tex")).toBe(false);
    expect(isTexFile("book/.tex")).toBe(false);
  });
});
