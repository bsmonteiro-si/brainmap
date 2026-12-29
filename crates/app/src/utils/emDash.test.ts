import { describe, expect, it } from "vitest";
import { EM_DASH, withEmDashes } from "./emDash";

describe("withEmDashes", () => {
  it.each([
    ["a -- b", `a ${EM_DASH} b`],
    ["1990--2000", `1990${EM_DASH}2000`],
    ["-- quote", `${EM_DASH} quote`],
    ["one -- two -- three", `one ${EM_DASH} two ${EM_DASH} three`],
    ["**bold** -- text", `**bold** ${EM_DASH} text`],
    ["fim -- (nota)", `fim ${EM_DASH} (nota)`],
    ["one --aside-- two", `one ${EM_DASH}aside${EM_DASH} two`],
    ["`code`--text", `\`code\`${EM_DASH}text`],
    ["[l](dir/x.md)--text", `[l](dir/x.md)${EM_DASH}text`],
    ["**bold**--text", `**bold**${EM_DASH}text`],
  ])("shows %j as %j", (text, expected) => {
    expect(withEmDashes(text)).toBe(expected);
  });

  it.each([
    "---", "| --- | :--: |", "a --> b", "a <-- b", "<!-- note -->", "a \\-- b",
    "run --force", "(--write)", "--verify checks it",
    "docs/a--b.md", "file.md#i--titulo", "https://x.org/a--b", "a_b--c",
    "[!math a -- b]", "`a -- b`", "[x](a -- b.md)",
    "f(--write)", "var(--accent)", "x=--y", "www.a--b.org",
  ])("leaves %j as it is", (text) => {
    expect(withEmDashes(text)).toBe(text);
  });

  it("stays fast after a very long word, such as an embedded image", () => {
    const line = `![](data:image/png;base64,${"A".repeat(200_000)}) -- x`;

    const start = performance.now();
    expect(withEmDashes(line).endsWith(`${EM_DASH} x`)).toBe(true);

    expect(performance.now() - start).toBeLessThan(1000);
  });
});
