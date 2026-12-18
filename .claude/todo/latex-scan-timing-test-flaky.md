# LaTeX scan timing test fails under full-suite load

This is a test flakiness problem, observed on 2026-12-18.

`latexScan.property.test.ts` › "searches the delimiter of \verb within a bounded window of the line" compares two `performance.now()` timings (40,000 against 10,000 `\verb` items) and expects a ratio below 10. It failed once in a full `npx vitest run` (110 files in parallel) and passed three times in a row when run alone, with no change to the LaTeX code. A single timing sample is at the mercy of worker scheduling and garbage collection.

Options: take the median of several runs per size, compare against a larger ratio with a larger size gap, or count work instead of time (instrument the delimiter search with a step counter that the test reads).
