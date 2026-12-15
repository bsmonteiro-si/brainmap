import { describe, it, expect } from "vitest";
import { isLatexSource, isTexFile } from "./fileExtensions";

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

describe("isLatexSource", () => {
  it("accepts documents, packages and classes in any case", () => {
    expect(isLatexSource("book/main.tex")).toBe(true);
    expect(isLatexSource("my.sty")).toBe(true);
    expect(isLatexSource("THESIS.CLS")).toBe(true);
  });

  it("rejects other files and names that are only an extension", () => {
    expect(isLatexSource("refs.bib")).toBe(false);
    expect(isLatexSource("main.tex.bak")).toBe(false);
    expect(isLatexSource(".tex")).toBe(false);
    expect(isLatexSource("book/.sty")).toBe(false);
  });
});
