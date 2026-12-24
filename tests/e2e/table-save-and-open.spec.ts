import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { clickFile, executeAsyncJs, waitForTreeLoaded, sleep } from "./helpers.js";

/**
 * Regressions: auto-save after a table edit sent the cursor and the view to
 * the start of the file, and tables stayed raw when a file opened until the
 * user clicked outside them. Both depend on layout and on WKWebView's idle
 * scheduling, which jsdom does not have.
 */
// Unique per run, so a repeated run on the same app does not meet the late
// file events of the previous one.
const NOTE_PATH = `E2E Tables ${process.pid}.md`;
const OTHER_PATH = `E2E Other ${process.pid}.md`;
// Time for a late scroll jump to show after the awaited state is reached.
const SETTLE_MS = 1500;
const FORMATTED_HEADER = "| Name  | Value            |";

const paragraphs = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `Paragraph ${from + i} with some text to fill the line.`).join("\n\n");

const note = (id: string, title: string, body: string) =>
  `---\nid: ${id}\ntitle: ${title}\ntype: concept\ntags: []\ncreated: 2026-12-24\nmodified: 2026-12-24\n---\n${body}\n`;

const TABLE = "| Name | Value |\n| ---- | ----- |\n| alpha | first |\n| beta | second |";

interface EditorInfo {
  scrollTop: number;
  head: number;
  doc: string;
  widgets: number;
}

/** Null while no editor is shown. */
async function editorInfo(client: E2EClient): Promise<EditorInfo | null> {
  const raw = await client.executeJs(`
    (function() {
      var content = document.querySelector('.editor-view-layer--active .cm-content');
      if (!content || !content.cmTile) return 'null';
      var view = content.cmTile.view;
      return JSON.stringify({
        scrollTop: view.scrollDOM.scrollTop,
        head: view.state.selection.main.head,
        doc: view.state.doc.toString(),
        widgets: content.querySelectorAll('table').length,
      });
    })()
  `);
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

/** Polls instead of sleeping: WKWebView slows timers down in a covered window. */
async function waitForEditor(
  client: E2EClient,
  what: string,
  ready: (info: EditorInfo) => boolean,
  timeoutMs = 12_000,
): Promise<EditorInfo> {
  const deadline = Date.now() + timeoutMs;
  let last: EditorInfo | null = null;
  while (Date.now() < deadline) {
    last = await editorInfo(client);
    if (last && ready(last)) return last;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what} (scrollTop ${last?.scrollTop}, cursor ${last?.head})`);
}

describe("Tables in the edit view", () => {
  let client: E2EClient;
  let files: string[] = [];

  beforeAll(async () => {
    client = await getClient();
    await waitForTreeLoaded(client);
    const root: string = await executeAsyncJs(client, `
      const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
      return useWorkspaceStore.getState().info?.root || '';
    `);
    expect(root.length).toBeGreaterThan(0);
    files = [path.join(root, NOTE_PATH), path.join(root, OTHER_PATH)];
    fs.writeFileSync(files[0], note("e2e00000-0000-4000-8000-000000000001", "E2E Tables", `${paragraphs(1, 150)}\n\n${TABLE}\n\n${paragraphs(151, 60)}`));
    fs.writeFileSync(files[1], note("e2e00000-0000-4000-8000-000000000002", "E2E Other", "Nothing here."));
    await client.waitForSelector(`[data-tree-path="${NOTE_PATH}"]`, 10_000);
    await client.waitForSelector(`[data-tree-path="${OTHER_PATH}"]`, 10_000);
  });

  afterAll(async () => {
    await executeAsyncJs(client, `
      const { useTabStore } = await import('/src/stores/tabStore.ts');
      const { useEditorStore } = await import('/src/stores/editorStore.ts');
      useTabStore.getState().closeAllTabs();
      useEditorStore.getState().clear();
      return 'cleaned';
    `);
    for (const file of files) fs.rmSync(file, { force: true });
  });

  it("keeps the position when auto-save formats a table, and renders the table on return", async () => {
    await clickFile(client, NOTE_PATH);
    await waitForEditor(client, "the note to open", (e) => e.doc.includes("Paragraph 210"));

    // Edit a cell in the middle of the note, making the table need formatting.
    await client.executeJs(`
      (function() {
        var view = document.querySelector('.editor-view-layer--active .cm-content').cmTile.view;
        var at = view.state.doc.toString().indexOf('first') + 5;
        view.focus();
        view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
        view.dispatch({ changes: { from: at, insert: ' and longer' }, selection: { anchor: at + 11 }, userEvent: 'input.type' });
        return 'EDITED';
      })()
    `);
    const edited = await waitForEditor(client, "the edited cell to scroll into view", (e) => e.scrollTop > 500);
    expect(edited.widgets).toBe(0);

    await waitForEditor(client, "auto-save to format the table", (e) => e.doc.includes(FORMATTED_HEADER));
    await sleep(SETTLE_MS);

    const saved = (await editorInfo(client))!;
    expect(fs.readFileSync(files[0], "utf-8")).toContain(FORMATTED_HEADER);
    expect(saved.head).toBe(saved.doc.indexOf("first and longer") + "first and longer".length);
    expect(Math.abs(saved.scrollTop - edited.scrollTop)).toBeLessThan(5);

    // Leave with the cursor in the table, then come back without clicking.
    await clickFile(client, OTHER_PATH);
    await waitForEditor(client, "the other note to open", (e) => e.doc.includes("Nothing here."));
    await clickFile(client, NOTE_PATH);
    await waitForEditor(client, "the position to be restored", (e) => e.doc.includes(FORMATTED_HEADER) && e.scrollTop > 500);
    await sleep(SETTLE_MS);

    const reopened = (await editorInfo(client))!;
    expect(reopened.head).toBe(saved.head);
    expect(reopened.scrollTop).toBeGreaterThan(500);
    expect(reopened.widgets).toBe(1);
  });
});
