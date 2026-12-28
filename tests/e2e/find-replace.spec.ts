import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { clickFile, executeAsyncJs, waitForTreeLoaded } from "./helpers.js";

/** Position and size of the bar, which jsdom does not compute. */
const NOTE_PATH = `E2E Find ${process.pid}.md`;
const LINES = Array.from({ length: 200 }, (_, i) => `Line ${i + 1} has a needle in it.`).join("\n\n");
const NOTE = `---\nid: e2e00000-0000-4000-8000-000000000020\ntitle: E2E Find\ntype: concept\ncreated: 2026-12-28\nmodified: 2026-12-28\n---\n${LINES}\n`;

interface Layout { bar: DOMRect; editor: DOMRect; find: DOMRect; replace: DOMRect | null; count: string; match: DOMRect | null }

describe("Find and replace bar", () => {
  let client: E2EClient;
  let note = "";

  const press = (key: string, target: string) => client.executeJs(`
    document.querySelector(${JSON.stringify(target)}).dispatchEvent(new KeyboardEvent('keydown', {
      key: '${key}', code: 'Key${key.toUpperCase()}', keyCode: ${key.toUpperCase().charCodeAt(0)}, metaKey: true, bubbles: true, cancelable: true,
    }))
  `);

  async function layout(): Promise<Layout> {
    const raw = await client.executeJs(`
      (function() {
        var editor = document.querySelector('.editor-view-layer--active .cm-editor');
        var rect = function(el) { if (!el || !el.getClientRects().length) return null; var r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
        var inputs = editor.querySelectorAll('.cm-find input');
        return JSON.stringify({
          bar: rect(editor.querySelector('.cm-find')), editor: rect(editor), find: rect(inputs[0]), replace: rect(inputs[1]),
          count: editor.querySelector('.cm-find-count').textContent, match: rect(editor.querySelector('.cm-searchMatch-selected')),
        });
      })()
    `);
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  }

  beforeAll(async () => {
    client = await getClient();
    await waitForTreeLoaded(client);
    const root = await executeAsyncJs(client, `
      const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
      return useWorkspaceStore.getState().info.root;
    `);
    note = path.join(root, NOTE_PATH);
    fs.writeFileSync(note, NOTE);
    await client.waitForSelector(`[data-tree-path="${NOTE_PATH}"]`);
    await clickFile(client, NOTE_PATH);
    await client.waitForText("Line 1 has");
  });

  afterAll(async () => {
    await executeAsyncJs(client, `
      const { useTabStore } = await import('/src/stores/tabStore.ts');
      const { useEditorStore } = await import('/src/stores/editorStore.ts');
      useTabStore.getState().closeAllTabs();
      useEditorStore.getState().clear();
      return 'cleaned';
    `);
    fs.rmSync(note, { force: true });
  });

  it("opens across the top of the editor with a wide field", async () => {
    await press("f", ".editor-view-layer--active .cm-content");
    await client.waitForSelector(".cm-find");

    const { bar, editor, find, replace } = await layout();
    expect(Math.abs(bar.top - editor.top)).toBeLessThan(3);
    expect(bar.width).toBeGreaterThan(editor.width - 5);
    expect(find.width).toBeGreaterThan(200);
    expect(replace).toBeNull();
  });

  it("shows replace on Cmd+R, aligned with the find field", async () => {
    await press("r", ".cm-find input");

    const { find, replace } = await layout();
    expect(replace).not.toBeNull();
    expect(replace!.left).toBe(find.left);
    expect(replace!.top).toBeGreaterThan(find.bottom);
  });

  it("brings the match into view below the bar", async () => {
    await client.executeJs(`
      (function() {
        var input = document.querySelector('.cm-find input');
        input.value = 'Line 150 has';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await client.waitForSelector(".cm-searchMatch-selected");

    // The editor scrolls in its next frame.
    await vi.waitFor(async () => {
      const { bar, editor, count, match } = await layout();
      expect(count).toBe("1 of 1");
      expect(match!.top).toBeGreaterThan(bar.bottom);
      expect(match!.bottom).toBeLessThan(editor.bottom);
    }, 5000);
  });
});
