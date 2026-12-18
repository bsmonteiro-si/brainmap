import { describe, it, expect } from "vitest";
import { searchSettings } from "./settingsSearch";

const ids = (q: string) => searchSettings(q).map((e) => e.id);

describe("searchSettings", () => {
  it("returns nothing for an empty or blank query", () => {
    expect(searchSettings("")).toEqual([]);
    expect(searchSettings("   ")).toEqual([]);
  });

  it("ignores case and diacritics", () => {
    expect(ids("SPELL")).toContain("editor.spellCheck");
    expect(ids("spéll")).toContain("editor.spellCheck");
  });

  it("ranks a label prefix above a label substring above a card, section or keyword match", () => {
    const results = ids("size");
    // "Size" (label prefix) comes before "Header font size" (label substring).
    expect(results.indexOf("editor.fontSize")).toBeLessThan(results.indexOf("layout.headerFontSize"));
    // "Default width" matches only through its keyword "size" and comes after both.
    expect(results.indexOf("layout.headerFontSize")).toBeLessThan(results.indexOf("canvas.cardWidth"));
  });

  it("finds rows through keywords that are not in the label", () => {
    expect(ids("wrap")).toContain("editor.lineWrapping");
    expect(ids("sticky")).toEqual(expect.arrayContaining(["canvas.stickyColor", "canvas.stickyPin", "canvas.stickyCurl"]));
  });

  it("matches a multi-word query word by word across label, card and section", () => {
    expect(ids("sticky color")).toEqual(["canvas.stickyColor"]);
    expect(ids("sticky pin")).toEqual(["canvas.stickyPin"]);
    expect(ids("editor font size")).toContain("editor.fontSize");
    expect(ids("canvas minimap")).toEqual(["canvas.minimap"]);
    expect(ids("graph tooltip")).toEqual(expect.arrayContaining(["graph.tooltipSize", "graph.tooltipTags"]));
  });

  it("finds rows by card and section names", () => {
    expect(ids("tooltip")).toEqual(expect.arrayContaining(["graph.tooltipSize", "graph.tooltipTags"]));
    expect(ids("appearance")).toContain("general.theme");
  });

  it("returns nothing when no row matches", () => {
    expect(searchSettings("zzzz-no-such-setting")).toEqual([]);
  });
});
