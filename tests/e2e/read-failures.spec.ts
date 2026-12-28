import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { executeAsyncJs, waitForTreeLoaded } from "./helpers.js";

/**
 * A workspace in a cloud folder, as the real backend sees it: a file that
 * cannot be read (`chmod 000`), and a load that hangs. The second one uses a
 * named pipe called `slow.md`: reading it blocks until something is written.
 */
const NOTE_PATH = `E2E Unreadable ${process.pid}.md`;
const NOTE = "---\nid: e2e00000-0000-4000-8000-000000000010\ntitle: E2E Unreadable\ntype: concept\ncreated: 2026-12-28\nmodified: 2026-12-28\n---\nbody\n";

const store = (client: E2EClient, expression: string) =>
  executeAsyncJs(client, `
    const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
    const { useSegmentStore } = await import('/src/stores/segmentStore.ts');
    const { useGraphStore } = await import('/src/stores/graphStore.ts');
    const ws = useWorkspaceStore.getState(), seg = useSegmentStore.getState(), graph = useGraphStore.getState();
    return JSON.stringify(${expression});
  `).then((raw) => (typeof raw === "string" ? JSON.parse(raw) : raw));

async function until(what: string, check: () => Promise<boolean>, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const clickButton = (client: E2EClient, name: string) =>
  client.executeJs(`
    (function() {
      var b = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === ${JSON.stringify(name)});
      if (!b) return false;
      b.click();
      return true;
    })()
  `);

describe("Files that cannot be read and slow loads", () => {
  let client: E2EClient;
  let root = "";
  let note = "";
  let slowDir = "";

  beforeAll(async () => {
    client = await getClient();
    await waitForTreeLoaded(client);
    root = await store(client, "ws.info.root");
    note = path.join(root, NOTE_PATH);
    slowDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "brainmap-e2e-slow-")));
    fs.writeFileSync(path.join(slowDir, "a.md"), NOTE);
    execFileSync("mkfifo", [path.join(slowDir, "slow.md")]);
  });

  afterAll(async () => {
    fs.rmSync(note, { force: true });
    await executeAsyncJs(client, `
      const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
      const { useSegmentStore } = await import('/src/stores/segmentStore.ts');
      const slow = useSegmentStore.getState().getSegmentByPath(${JSON.stringify(slowDir)});
      if (slow) {
        await useWorkspaceStore.getState().closeSegment(slow.id);
        useSegmentStore.getState().removeSegment(slow.id);
      }
      return 'cleaned';
    `);
    fs.rmSync(slowDir, { recursive: true, force: true });
  });

  it("lists an unreadable file in the banner and loads it on Try again", async () => {
    fs.writeFileSync(note, NOTE);
    fs.chmodSync(note, 0o000);
    await executeAsyncJs(client, `
      const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
      await useWorkspaceStore.getState().refreshSegment();
      return 'ok';
    `);

    await client.waitForText("1 file could not be read");
    expect(await store(client, "ws.info.read_failures.map((f) => f.path)")).toEqual([NOTE_PATH]);
    expect(await store(client, `graph.nodes.has(${JSON.stringify(NOTE_PATH)})`)).toBe(false);

    fs.chmodSync(note, 0o644);
    expect(await clickButton(client, "Try again")).toBe(true);

    await until("the note to load", () => store(client, `graph.nodes.has(${JSON.stringify(NOTE_PATH)})`));
    expect(await store(client, "ws.info.read_failures")).toEqual([]);
    expect(await client.executeJs("document.body.innerText.includes('could not be read')")).toBe(false);
  });

  it("reports and clears a failure that a file event brings, without a refresh", async () => {
    fs.writeFileSync(note, NOTE.replace("title: E2E Unreadable", "title: E2E Changed"));
    fs.chmodSync(note, 0o000);
    await client.waitForText("1 file could not be read");
    expect(await store(client, "ws.info.read_failures.map((f) => f.stale)")).toEqual([true]);

    fs.chmodSync(note, 0o644);
    fs.writeFileSync(note, NOTE);
    await until("the banner to clear", async () => (await store(client, "ws.info.read_failures.length")) === 0);
  });

  it("keeps the current segment usable during a slow load, asked for twice, and then shows it", async () => {
    const openSlow = `
      const { openFolderAsSegment } = await import('/src/stores/segmentActions.ts');
      openFolderAsSegment(${JSON.stringify(slowDir)});
      return 'asked';
    `;
    await executeAsyncJs(client, openSlow);
    await until("the load to start", async () => (await store(client, "ws.openingPaths")).length === 1);
    await executeAsyncJs(client, openSlow);

    expect(await store(client, "ws.info.root")).toBe(root);
    expect(await store(client, "ws.switchInProgress")).toBe(false);
    await client.waitForText("Opening ");
    // The backend still answers for the segment on screen.
    expect(await executeAsyncJs(client, `
      const { getAPI } = await import('/src/api/bridge.ts');
      return (await (await getAPI()).readNote(${JSON.stringify(NOTE_PATH)})).title;
    `)).toBe("E2E Unreadable");

    // One write ends one read. A second load would hang here.
    fs.writeFileSync(path.join(slowDir, "slow.md"), "not a note\n");

    await until("the slow segment to show", async () => (await store(client, "ws.info.root")) === slowDir);
    expect(await store(client, "ws.openingPaths")).toEqual([]);
    expect(await store(client, "graph.nodes.has('a.md')")).toBe(true);
  });
});
