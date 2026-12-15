import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { scanLatex, type LatexDoc, type Range } from "./latexScan";

// ── Properties ───────────────────────────────────────────────────────────

const FRAGMENTS = [
  "\\begin{itemize}", "\\end{itemize}", "\\begin{align}", "\\end{align}", "\\begin{verbatim}", "\\end{verbatim}",
  "\\begin{document}", "\\end{document}", "\\section", "\\section*", "\\label", "\\ref", "\\cite", "\\textbf",
  "\\text", "\\url", "\\href", "\\verb|", "\\newcommand", "\\def\\x", "\\\\", "\\{", "\\}", "\\$", "\\%",
  "\\[", "\\]", "\\(", "\\)", "{", "}", "[", "]", "$", "$$", "%", "\n", "\n\n", " ", "a", "é", "#1", ",", "*", "|",
];

const latexLike = fc.array(fc.constantFrom(...FRAGMENTS), { maxLength: 200 }).map((parts) => parts.join(""));

function allRanges(doc: LatexDoc): Range[] {
  return [
    ...doc.environments.flatMap((e) => [e.begin, e.end]),
    ...doc.problems.map((p) => p.range),
    ...doc.sections.map((s) => s.titleRange),
    ...doc.labels.map((l) => l.range),
    ...doc.refs.map((r) => r.range),
    ...doc.cites.map((c) => c.range),
    ...doc.inputs.map((i) => i.range),
    ...doc.styled.map((s) => s.range),
    ...doc.math.map((m) => m.range),
    ...doc.opaque,
    ...[doc.documentclass, doc.beginDocument, doc.endDocument].filter((r): r is Range => r !== null),
  ];
}

describe("scanLatex, properties", () => {
  it("never throws and keeps every range inside the text", () => {
    fc.assert(
      fc.property(latexLike, (text) => {
        const doc = scanLatex(text);
        for (const range of allRanges(doc)) {
          expect(range.from).toBeGreaterThanOrEqual(0);
          expect(range.to).toBeLessThanOrEqual(text.length);
          expect(range.from).toBeLessThanOrEqual(range.to);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("keeps opaque ranges sorted, disjoint and non-empty", () => {
    fc.assert(
      fc.property(latexLike, (text) => {
        const { opaque } = scanLatex(text);
        for (let i = 0; i < opaque.length; i++) {
          expect(opaque[i].to).toBeGreaterThan(opaque[i].from);
          if (i > 0) expect(opaque[i].from).toBeGreaterThanOrEqual(opaque[i - 1].to);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("keeps sections, environments and problems in document order", () => {
    fc.assert(
      fc.property(latexLike, (text) => {
        const doc = scanLatex(text);
        const starts = [
          doc.sections.map((s) => s.from),
          doc.environments.map((e) => e.begin.from),
          doc.problems.map((p) => p.range.from),
        ];
        for (const list of starts) expect(list).toEqual([...list].sort((a, b) => a - b));
      }),
      { numRuns: 400 },
    );
  });

  it("never records a styled range that is empty", () => {
    fc.assert(
      fc.property(latexLike, (text) => {
        for (const styled of scanLatex(text).styled) expect(styled.range.to).toBeGreaterThan(styled.range.from);
      }),
      { numRuns: 200 },
    );
  });

  it.each([
    ["unclosed style groups", "\\textbf{".repeat(50_000)],
    ["unclosed opaque arguments", "\\url{ ".repeat(50_000)],
    ["opaque arguments that end at a line break", "\\url{\n".repeat(50_000)],
    ["unclosed optional arguments", "\\section[".repeat(50_000)],
    ["unclosed environments", "\\begin{a}".repeat(50_000)],
    ["unclosed math", "$ a \\text{ ".repeat(50_000)],
    ["nested closed references", "\\ref{".repeat(30_000) + "}".repeat(30_000)],
    ["nested closed citations and titles", "\\cite{\\section{".repeat(15_000) + "}}".repeat(15_000)],
    ["ends that match no open environment", "\\begin{a}".repeat(30_000) + "\\end{b}".repeat(30_000)],
    ["\\verb with delimiters that never close", Array.from({ length: 40_000 }, (_, i) => `\\verb${String.fromCharCode(0x4e00 + i)}x `).join("")],
    ["nested titles across paragraphs", "\\section{\n\n".repeat(30_000) + "}".repeat(30_000)],
  ])("scans %s in linear time", (_label, text) => {
    const started = performance.now();

    scanLatex(text);

    // A linear scan of this input takes a few tens of milliseconds; a
    // quadratic one takes many seconds.
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("searches the delimiter of \\verb within a bounded window of the line", () => {
    // One line, each \\verb with a delimiter that never comes again: a search
    // to the end of the line makes the scan quadratic.
    const input = (count: number) =>
      Array.from({ length: count }, (_, i) => `\\verb${String.fromCharCode(0x1000 + i)}x `).join("");
    const time = (count: number) => {
      const text = input(count);
      const started = performance.now();
      scanLatex(text);
      return performance.now() - started;
    };
    time(2_000);

    const small = Math.max(time(10_000), 1);
    const large = time(40_000);

    expect(large / small).toBeLessThan(10);
  });
});
