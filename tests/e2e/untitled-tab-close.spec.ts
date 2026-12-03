import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { clickFolder, clickFile, executeAsyncJs, isFolderExpanded, waitForTreeLoaded, sleep } from "./helpers.js";

/**
 * Regression: closing a dirty untitled tab with "Don't Save" used to replace
 * the body of the neighboring note with the untitled text, and auto-save wrote
 * it to disk 1.5 seconds later.
 */

const NOTE_FOLDER = "People";
const NOTE_PATH = "People/Francis Galton.md";
const NOTE_TAB_TITLE = "Francis Galton";
const DRAFT = "E2E-UNTITLED-DRAFT our goal is to talk about this ticket";
// Longer than the 1500 ms auto-save debounce.
const AUTO_SAVE_WAIT_MS = 3000;

async function activeTabTitle(client: E2EClient): Promise<string> {
  return client.executeJs(`
    (function() {
      var title = document.querySelector('.tab-item--active .tab-title');
      return title ? title.textContent.trim() : '';
    })()
  `);
}

async function clickButtonByText(client: E2EClient, text: string): Promise<string> {
  return client.executeJs(`
    (function() {
      var btns = document.querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].textContent.trim() === ${JSON.stringify(text)}) { btns[i].click(); return 'CLICKED'; }
      }
      return 'NOT_FOUND';
    })()
  `);
}

async function closeTabByTitle(client: E2EClient, title: string): Promise<string> {
  return client.executeJs(`
    (function() {
      var tabs = document.querySelectorAll('.tab-item');
      for (var i = 0; i < tabs.length; i++) {
        var t = tabs[i].querySelector('.tab-title');
        if (t && t.textContent.trim() === ${JSON.stringify(title)}) {
          var btn = tabs[i].querySelector('.tab-close');
          if (!btn) return 'NO_CLOSE_BUTTON';
          btn.click();
          return 'CLICKED';
        }
      }
      return 'NOT_FOUND';
    })()
  `);
}

describe("Closing a dirty untitled tab", () => {
  let client: E2EClient;
  let noteFile: string;
  let folderWasExpanded = false;

  beforeAll(async () => {
    client = await getClient();
    await waitForTreeLoaded(client);
    const wsRoot = await executeAsyncJs(client, `
      const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
      return useWorkspaceStore.getState().info?.root || '';
    `);
    expect(typeof wsRoot === "string" && wsRoot.length > 0).toBe(true);
    noteFile = path.join(wsRoot, NOTE_PATH);
    folderWasExpanded = await isFolderExpanded(client, NOTE_FOLDER);
  });

  afterAll(async () => {
    // Close whatever this spec left open and put the note back as seeded.
    await executeAsyncJs(client, `
      const { useTabStore } = await import('/src/stores/tabStore.ts');
      const { useEditorStore } = await import('/src/stores/editorStore.ts');
      const { useUIStore } = await import('/src/stores/uiStore.ts');
      if (useUIStore.getState().unsavedChangesTabId) {
        const { resolveUnsavedChanges } = await import('/src/stores/unsavedChangesPrompt.ts');
        resolveUnsavedChanges('cancel');
      }
      useTabStore.getState().closeAllTabs();
      useEditorStore.getState().clear();
      return 'cleaned';
    `);
    if (noteFile) {
      fs.copyFileSync(path.join(import.meta.dirname, "../../seed", NOTE_PATH), noteFile);
    }
    if (!folderWasExpanded && (await isFolderExpanded(client, NOTE_FOLDER))) {
      await clickFolder(client, NOTE_FOLDER);
    }
    await sleep(300);
  });

  it("leaves the neighboring note untouched on disk and in the editor", async () => {
    // Arrange: a note tab, then an untitled tab with text next to it.
    if (!(await isFolderExpanded(client, NOTE_FOLDER))) {
      await clickFolder(client, NOTE_FOLDER);
      await sleep(400);
    }
    await clickFile(client, NOTE_PATH);
    await client.waitForSelector(".cm-content", 10_000);
    await sleep(500);
    expect(await activeTabTitle(client)).toBe(NOTE_TAB_TITLE);
    const before = fs.readFileSync(noteFile, "utf-8");

    expect(
      await client.executeJs(`
        (function() {
          var btn = document.querySelector('.tab-new-btn');
          if (!btn) return 'NOT_FOUND';
          btn.click();
          return 'CLICKED';
        })()
      `),
    ).toBe("CLICKED");
    await sleep(500);
    const untitledTitle = await activeTabTitle(client);
    expect(untitledTitle.startsWith("Untitled")).toBe(true);

    expect(
      await client.executeJs(`
        (function() {
          var content = document.querySelector('.cm-content');
          if (!content) return 'NO_CONTENT';
          var view = content.cmTile && content.cmTile.view;
          if (!view) return 'NO_VIEW';
          view.dispatch({ changes: { from: 0, insert: ${JSON.stringify(DRAFT)} } });
          return 'INSERTED';
        })()
      `),
    ).toBe("INSERTED");
    await sleep(300);

    // Act: close the untitled tab and choose "Don't Save".
    expect(await closeTabByTitle(client, untitledTitle)).toBe("CLICKED");
    await client.waitForText("Your changes will be lost", 5_000);
    expect(await clickButtonByText(client, "Don't Save")).toBe("CLICKED");
    await sleep(AUTO_SAVE_WAIT_MS);

    // Assert: the note is active, shows its own text, and its file is unchanged.
    expect(await activeTabTitle(client)).toBe(NOTE_TAB_TITLE);
    const editorText: string = await client.executeJs(`
      (function() {
        var content = document.querySelector('.cm-content');
        return content ? content.textContent : '';
      })()
    `);
    expect(editorText).not.toContain("E2E-UNTITLED-DRAFT");
    const after = fs.readFileSync(noteFile, "utf-8");
    expect(after).not.toContain("E2E-UNTITLED-DRAFT");
    expect(after).toBe(before);
  });
});
