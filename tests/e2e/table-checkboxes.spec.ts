import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { clickFile, executeAsyncJs, waitForTreeLoaded, sleep } from "./helpers.js";

/**
 * Regression: a short column next to long ones shrank until its header broke
 * inside the word ("St / at / us"). Also covers toggling a checkbox cell with
 * auto-save. Column widths need real layout, which jsdom does not have.
 */
const NOTE_PATH = `E2E Checkboxes ${process.pid}.md`;
const LONG = "Causal Online Learning of Safe Regions in Cloud Radio Access Networks ".repeat(6).trim();
const TABLE = `| Status | Title | Note |\n|---|---|---|\n| ✅ | ${LONG} | ${LONG} |\n| ◻ | ${LONG} | ${LONG} |`;
const UNBREAKABLE = `| Status | Link |\n|---|---|\n| ok | ${"x".repeat(600)} |`;

interface TableInfo {
  headerLines: number;
  checked: boolean[];
  contentOverflow: number;
}

async function tableInfo(client: E2EClient): Promise<TableInfo | null> {
  const raw = await client.executeJs(`
    (function() {
      var layer = document.querySelector('.editor-view-layer--active');
      var th = layer && layer.querySelector('table th');
      if (!th) return 'null';
      var range = document.createRange();
      range.selectNodeContents(th);
      var scroller = layer.querySelector('.cm-scroller');
      return JSON.stringify({
        headerLines: range.getClientRects().length,
        checked: Array.from(layer.querySelectorAll('table input')).map(function(b) { return b.checked; }),
        contentOverflow: scroller.scrollWidth - scroller.clientWidth,
      });
    })()
  `);
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

async function waitFor<T>(what: string, read: () => Promise<T | null>, timeoutMs = 12_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

describe("Checkbox cells in tables", () => {
  let client: E2EClient;
  let file = "";

  beforeAll(async () => {
    client = await getClient();
    await waitForTreeLoaded(client);
    const root: string = await executeAsyncJs(client, `
      const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
      return useWorkspaceStore.getState().info?.root || '';
    `);
    expect(root.length).toBeGreaterThan(0);
    file = path.join(root, NOTE_PATH);
    fs.writeFileSync(file, `---\nid: e2e00000-0000-4000-8000-000000000003\ntitle: E2E Checkboxes\ntype: concept\ntags: []\ncreated: 2026-12-26\nmodified: 2026-12-26\n---\nIntro\n\n${TABLE}\n\n${UNBREAKABLE}\n`);
    await client.waitForSelector(`[data-tree-path="${NOTE_PATH}"]`, 10_000);
  });

  afterAll(async () => {
    await executeAsyncJs(client, `
      const { useTabStore } = await import('/src/stores/tabStore.ts');
      const { useEditorStore } = await import('/src/stores/editorStore.ts');
      useTabStore.getState().closeAllTabs();
      useEditorStore.getState().clear();
      return 'cleaned';
    `);
    fs.rmSync(file, { force: true });
  });

  it("keeps a short header on one line and saves a toggled box", async () => {
    await clickFile(client, NOTE_PATH);
    const opened = await waitFor("the table to render", () => tableInfo(client));
    expect(opened.headerLines).toBe(1);
    expect(opened.contentOverflow).toBe(0);
    expect(opened.checked).toEqual([true, false]);

    await client.executeJs(`
      (function() {
        var box = document.querySelectorAll('.editor-view-layer--active table input')[1];
        box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        return 'CLICKED';
      })()
    `);
    await waitFor("auto-save to write the checked box", async () => (fs.readFileSync(file, "utf-8").match(/✅/g)?.length === 2 ? true : null));

    const saved = (await tableInfo(client))!;
    expect(saved.checked).toEqual([true, true]);
  });
});
