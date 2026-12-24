import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { EditorState } from "@codemirror/state";
import { syncChanges } from "./contentSync";
import { formatMarkdownTables, parseCells } from "./tableFormatter";

/** Applies the sync to a document whose cursor is at `cursor`. */
function sync(before: string, after: string, cursor = 0) {
  const state = EditorState.create({ doc: before, selection: { anchor: cursor } });
  const next = state.update({ changes: syncChanges(before, after) }).state;
  return { text: next.doc.toString(), cursor: next.selection.main.head };
}

describe("syncChanges", () => {
  it("always produces the new text", () => {
    const text = fc.array(fc.constantFrom("a", "b", " ", "\t", "|", "-", "\n"), { maxLength: 40 }).map((c) => c.join(""));
    fc.assert(fc.property(text, text, (before, after) => {
      expect(sync(before, after).text).toBe(after);
    }));
  });

  it("keeps the cursor on the same character of every cell when a table is formatted", () => {
    const before = "|Name|B|\n|:-|-:|\n|x|second cell|\n|a longer name|y|";
    const after = formatMarkdownTables(before);
    expect(after).not.toBe(before);

    for (const text of ["ame", "econd cell", "ell", "longer name"]) {
      expect(sync(before, after, before.indexOf(text)).cursor).toBe(after.indexOf(text));
    }
  });

  it.each(["| new | va", "| new |", "| new | "])("keeps text typed after a save paused the row %j", (row) => {
    const before = `| Name | Value |\n| ---- | ----- |\n${row}`;
    const saved = sync(before, formatMarkdownTables(before), before.length);

    const typed = saved.text.slice(0, saved.cursor) + "lue" + saved.text.slice(saved.cursor);

    const lastRow = formatMarkdownTables(typed).split("\n")[2];
    expect(parseCells(lastRow)).toEqual(["new", row.endsWith("va") ? "value" : "lue"]);
  });

  it.each([[["| new | va", " | thi", "rd"]], [["| new", " | va", " | third"]]])("keeps cells in order when a save lands between %j", (steps) => {
    let text = "| A | B | C |\n| --- | --- | --- |\n";
    let cursor = text.length;
    for (const step of steps) {
      const typed = text.slice(0, cursor) + step + text.slice(cursor);
      ({ text, cursor } = sync(typed, formatMarkdownTables(typed), cursor + step.length));
    }

    const cells = parseCells(text.split("\n")[2]);
    expect(cells.map((cell) => cell.replace(/ /g, ""))).toEqual(["new", "va", "third"]);
  });

  it.each(["| --- | --- |", "| ---: | ---: |"])("keeps the table valid when a save lands anywhere in the delimiter row %j", (row) => {
    for (let pause = 1; pause < row.length; pause++) {
      const typed = `| A | B |\n${row.slice(0, pause)}`;
      const saved = sync(typed, formatMarkdownTables(typed), typed.length);
      const finished = saved.text.slice(0, saved.cursor) + row.slice(pause) + saved.text.slice(saved.cursor);

      expect(formatMarkdownTables(finished), `pause at ${pause}`).toBe(formatMarkdownTables(`| A | B |\n${row}`));
    }
  });

  it.each(["| - | 5 | ok |", "| - | - | - |"])("keeps dash cells of the data row %j when saves land at any two points", (row) => {
    const head = "| A | B | C |\n| ---: | ---: | ---: |\n";
    for (let first = 1; first < row.length; first++) {
      for (let second = first + 1; second <= row.length; second++) {
        let text = head;
        let cursor = head.length;
        for (const step of [row.slice(0, first), row.slice(first, second), row.slice(second)]) {
          const typed = text.slice(0, cursor) + step + text.slice(cursor);
          ({ text, cursor } = sync(typed, formatMarkdownTables(typed), cursor + step.length));
        }
        expect(parseCells(text.split("\n")[2]), `saves at ${first} and ${second}`).toEqual(parseCells(row));
      }
    }
  });

  it("keeps the cursor after a space typed at the end of a cell", () => {
    const before = "| foo | b |\n| --- | - |\n| barbaz | c |";
    const cursor = before.indexOf("foo ") + 4;

    const result = sync(before, formatMarkdownTables(before), cursor);

    expect(result.cursor).toBe(result.text.indexOf("foo ") + 4);
  });

  it("keeps a cursor outside the changed lines when lines are added", () => {
    const result = sync("one\ntwo\nthree", "one\nnew\ntwo\nthree", "one\ntwo\nthr".length);

    expect(result.cursor).toBe("one\nnew\ntwo\nthr".length);
  });
});
