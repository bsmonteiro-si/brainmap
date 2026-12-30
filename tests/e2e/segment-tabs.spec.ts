import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { clickFile, executeAsyncJs, waitForTreeLoaded } from "./helpers.js";

/** Both segments have a canvas at this path, with a different card. */
const CANVAS = `E2E Same Path ${process.pid}.canvas`;
const canvas = (text: string) => JSON.stringify({ nodes: [{ id: "a", type: "text", text, x: 0, y: 0, width: 200, height: 80 }], edges: [] });
const cardsIn = (root: string) => JSON.parse(fs.readFileSync(path.join(root, CANVAS), "utf-8")).nodes.length;

const NAME = "e2e-second";

async function until<T>(what: string, read: () => Promise<T>, expected: T, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last: T;
  do {
    last = await read();
    if (JSON.stringify(last) === JSON.stringify(expected)) return;
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < deadline);
  throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(last)}`);
}

describe("Segment tabs", () => {
  let client: E2EClient;
  let first = "";
  let second = "";
  let container = "";

  const run = (body: string) => executeAsyncJs(client, `
    const { useWorkspaceStore } = await import('/src/stores/workspaceStore.ts');
    const { useSegmentStore } = await import('/src/stores/segmentStore.ts');
    const { openFolderAsSegment } = await import('/src/stores/segmentActions.ts');
    ${body}
  `);
  const shownRoot = () => run("return useWorkspaceStore.getState().info?.root ?? '';");
  const tabNames = async (): Promise<string[]> => {
    const raw = await client.executeJs("JSON.stringify(Array.from(document.querySelectorAll('.segment-tab-name')).map((e) => e.textContent))");
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  };
  const clickTab = (name: string) => client.executeJs(`
    Array.from(document.querySelectorAll('.segment-tab')).find((t) => t.textContent.includes(${JSON.stringify(name)})).click()
  `);
  const press = (key: string) => client.executeJs(`
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }))
  `);
  const cards = () => client.executeJs("document.querySelectorAll('.canvas-panel .react-flow__node').length").then(Number);

  beforeAll(async () => {
    client = await getClient();
    await waitForTreeLoaded(client);
    first = await shownRoot();
    container = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "brainmap-e2e-tabs-")));
    second = path.join(container, NAME);
    fs.mkdirSync(second);
    fs.writeFileSync(path.join(first, CANVAS), canvas("first"));
    fs.writeFileSync(path.join(second, CANVAS), canvas("second"));
  });

  afterAll(async () => {
    await run(`
      const { useTabStore } = await import('/src/stores/tabStore.ts');
      const { segments, openSegmentIds } = useSegmentStore.getState();
      // The folder of the first one is opened through a symlink (/var on macOS).
      const isSecond = (id) => segments.find((s) => s.id === id).path === ${JSON.stringify(second)};
      await useWorkspaceStore.getState().switchSegment(openSegmentIds.find((id) => !isSecond(id)));
      useTabStore.getState().closeAllTabs();
      const id = openSegmentIds.find(isSecond);
      if (id) { await useWorkspaceStore.getState().closeSegment(id); useSegmentStore.getState().removeSegment(id); }
    `);
    fs.rmSync(path.join(first, CANVAS), { force: true });
    fs.rmSync(container, { recursive: true, force: true });
  });

  it("shows the tabs in the header, at the top of the window", async () => {
    expect(await tabNames()).toEqual([path.basename(first)]);
    await run(`await openFolderAsSegment(${JSON.stringify(second)});`);
    await until("tabs", tabNames, [path.basename(first), NAME]);
    expect(await shownRoot()).toBe(second);

    const bar = JSON.parse(await client.executeJs(`
      (function() {
        var r = document.querySelector('.header-bar').getBoundingClientRect();
        return JSON.stringify({ box: [r.top, r.left, Math.round(r.width - document.documentElement.clientWidth)], height: r.height }) + ' ';
      })()
    `));
    expect(bar.box).toEqual([0, 0, 0]);
    expect(bar.height).toBeGreaterThan(25);
    await client.takeScreenshot(path.join(import.meta.dirname, "screenshots"));
  });

  it.each([0.5, 1, 2])("keeps the header clear of the window buttons and the status bar in the window at zoom %d", async (zoom) => {
    const setZoom = (value: number) => run(`
      const { useUIStore } = await import('/src/stores/uiStore.ts');
      useUIStore.setState({ uiZoom: ${value} });
    `);
    await setZoom(zoom);
    await new Promise((r) => setTimeout(r, 200));
    // Pixels of the window: the root zoom may or may not be in the rectangles.
    const box = JSON.parse(await client.executeJs(`
      (function() {
        var root = document.documentElement;
        var app = document.querySelector('.app').getBoundingClientRect();
        var scale = window.innerWidth / app.width;
        var rect = function(s) { return document.querySelector(s).getBoundingClientRect(); };
        return JSON.stringify({
          header: rect('.header-bar').height * scale, tab: rect('.segment-tab').left * scale,
          status: rect('.status-bar').bottom * scale, window: window.innerHeight, isMac: root.classList.contains('has-window-controls'),
        }) + ' ';
      })()
    `));
    await setZoom(1);
    if (box.isMac) {
      expect(box.header).toBeGreaterThan(41);
      expect(box.tab).toBeGreaterThan(80);
    }
    expect(Math.abs(box.status - box.window)).toBeLessThan(2);
  });

  it("keeps the segment menu inside a narrow window", async () => {
    const setZoom = (value: number) => run(`
      const { useUIStore } = await import('/src/stores/uiStore.ts');
      useUIStore.setState({ uiZoom: ${value} });
    `);
    await setZoom(2);
    await client.executeJs("document.querySelector('[data-segment-menu-trigger]').click()");
    await client.waitForSelector(".segment-menu");
    const edges = JSON.parse(await client.executeJs(`
      (function() {
        var menu = document.querySelector('.segment-menu').getBoundingClientRect(), header = document.querySelector('.header-bar').getBoundingClientRect();
        return JSON.stringify({ left: menu.left - header.left, right: header.right - menu.right }) + ' ';
      })()
    `));
    await client.executeJs("document.querySelector('[data-segment-menu-trigger]').click()");
    await setZoom(1);
    expect(edges.left).toBeGreaterThanOrEqual(0);
    expect(edges.right).toBeGreaterThanOrEqual(0);
  });

  it("switches with a click and with the keyboard", async () => {
    await clickTab(path.basename(first));
    await until("first segment", shownRoot, first);
    await press("}");
    await until("second segment", shownRoot, second);
    await press("{");
    await until("first segment", shownRoot, first);
  });

  it("stays on the segment while a dialog is open", async () => {
    const toggleSettings = (open: boolean) => run(`
      const { useUIStore } = await import('/src/stores/uiStore.ts');
      useUIStore.getState().${open ? "openSettings" : "closeSettings"}();
    `);
    await toggleSettings(true);
    await client.waitForSelector('[aria-modal="true"]');
    await press("}");
    await new Promise((r) => setTimeout(r, 500));
    expect(await shownRoot()).toBe(first);
    await toggleSettings(false);
  });

  it("saves a drawing in its own segment when the tab changes right after the edit", async () => {
    await client.waitForSelector(`[data-tree-path="${CANVAS}"]`);
    await clickFile(client, CANVAS);
    await until("cards", cards, 1);
    await clickTab(NAME);
    await until("second segment", shownRoot, second);
    await client.waitForSelector(`[data-tree-path="${CANVAS}"]`);
    await clickFile(client, CANVAS);
    await until("card of the second segment", () => client.executeJs("document.querySelector('.canvas-panel .react-flow__node')?.textContent.includes('second') ?? false"), true);

    await client.executeJs(`
      Array.from(document.querySelectorAll('.canvas-panel .canvas-toolbar button')).find((b) => b.title === 'Add text card').click()
    `);
    await until("cards", cards, 2);
    // Text still being typed in a card when the tab changes is saved too.
    await client.executeJs(`
      (function() {
        var card = Array.from(document.querySelectorAll('.canvas-panel .canvas-text-node')).find((n) => n.textContent.includes('second'));
        card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      })()
    `);
    await client.waitForSelector(".canvas-panel textarea.canvas-text-node-edit");
    await client.executeJs(`
      (function() {
        var area = document.querySelector('.canvas-panel textarea.canvas-text-node-edit');
        area.focus();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, 'typed');
        area.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await clickTab(path.basename(first));
    await until("first segment", shownRoot, first);
    expect(fs.readFileSync(path.join(second, CANVAS), "utf-8")).toContain('"typed"');

    // The same path is open in both segments: each shows and keeps its own file.
    await until("cards of the first segment", cards, 1);
    expect(cardsIn(second)).toBe(2);
    // Longer than the delay of the auto-save.
    await new Promise((r) => setTimeout(r, 3000));
    expect([cardsIn(first), cardsIn(second)]).toEqual([1, 2]);
  });

  it("brings the tabs back when the app starts again", async () => {
    // The page goes away before it can answer.
    await client.executeJs("setTimeout(() => location.reload(), 100)");
    await new Promise((r) => setTimeout(r, 3000));
    await client.waitForSelector(".segment-tab--active", 30_000);
    expect(await tabNames()).toEqual([path.basename(first), NAME]);
    expect(await shownRoot()).toBe(first);
  });
});
