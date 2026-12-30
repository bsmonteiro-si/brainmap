import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

const { readPlainFile, writePlainFile } = vi.hoisted(() => ({ readPlainFile: vi.fn(), writePlainFile: vi.fn() }));
vi.mock("../../api/bridge", () => ({ getAPI: () => Promise.resolve({ readPlainFile, writePlainFile }) }));
vi.mock("../../utils/logger", () => ({ log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() } }));

import { CanvasEditor } from "./CanvasEditor";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { lockDrawings, saveOpenDrawings } from "../../stores/drawingSaves";

const PATH = "a.canvas";
const BODY = JSON.stringify({ nodes: [{ id: "a", type: "text", text: "hi", x: 0, y: 0, width: 200, height: 80 }], edges: [] });
const pause = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** Number of cards in each write, in order. */
const writes = () => writePlainFile.mock.calls.map(([, json]) => JSON.parse(json).nodes.length);

async function renderLoaded() {
  const view = render(<CanvasEditor path={PATH} />);
  await waitFor(() => expect(view.container.querySelector('button[title="Add text card"]')).not.toBeNull());
  await pause(50);
  return view;
}
async function addCard(view: { container: HTMLElement }) {
  fireEvent.click(view.container.querySelector('button[title="Add text card"]')!);
  await pause(50);
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; });
  readPlainFile.mockReset().mockResolvedValue({ path: PATH, binary: false, body: BODY });
  writePlainFile.mockReset().mockResolvedValue(undefined);
  useWorkspaceStore.setState({ info: { name: "a", root: "/a", node_count: 0, edge_count: 0, read_failures: [] } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useWorkspaceStore.setState({ info: null });
});

describe("CanvasEditor saves", () => {
  it("writes an edit made during a save, also when the canvas closes, and nothing later", async () => {
    const view = await renderLoaded();
    let finish!: () => void;
    writePlainFile.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    await addCard(view);
    window.dispatchEvent(new CustomEvent("canvas:save", { detail: PATH }));
    await waitFor(() => expect(writes()).toEqual([2]));
    await addCard(view);
    view.unmount();
    finish();
    await waitFor(() => expect(writes()).toEqual([2, 3]));

    // Closed again before the file is read: an empty canvas must not be written.
    readPlainFile.mockReturnValue(new Promise(() => {}));
    render(<CanvasEditor path={PATH} />).unmount();
    await pause(50);
    expect(writes()).toEqual([2, 3]);
  });

  it("saves by itself an edit whose timer ended during a slow save", async () => {
    const view = await renderLoaded();
    let finish!: () => void;
    writePlainFile.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    await addCard(view);
    window.dispatchEvent(new CustomEvent("canvas:save", { detail: PATH }));
    await addCard(view);
    await pause(1700);
    expect(writes()).toEqual([2]);

    finish();

    await waitFor(() => expect(writes()).toEqual([2, 3]), { timeout: 3000 });
  });

  it("saves an undo made while the undone edit was being saved", async () => {
    const view = await renderLoaded();
    let finish!: () => void;
    writePlainFile.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    await addCard(view);
    window.dispatchEvent(new CustomEvent("canvas:save", { detail: PATH }));
    await waitFor(() => expect(writes()).toEqual([2]));
    const canvas = view.container.querySelector<HTMLElement>(".canvas-container")!;
    canvas.focus();
    fireEvent.keyDown(canvas, { key: "z", metaKey: true });
    await pause(50);
    finish();

    await waitFor(() => expect(writes()).toEqual([2, 1]), { timeout: 3000 });
  });

  it("deselects the card whose text loses the focus, so that Backspace does not delete it", async () => {
    const view = await renderLoaded();
    await addCard(view);
    fireEvent.click(view.container.querySelector(".react-flow__node")!);
    await waitFor(() => expect(view.container.querySelector(".react-flow__node.selected")).not.toBeNull());
    fireEvent.doubleClick(view.container.querySelector(".canvas-text-node")!);
    expect(document.activeElement?.tagName).toBe("TEXTAREA");

    // Not in `act`, which would hold the commit of the text back until the end.
    await saveOpenDrawings();

    await waitFor(() => expect(view.container.querySelector(".react-flow__node.selected")).toBeNull());
    expect(writes()).toEqual([2]);
  });

  it("gets no keys while the segment changes, except the tab shortcuts", () => {
    const onKey = vi.fn();
    document.addEventListener("keydown", onKey);
    onTestFinished(() => document.removeEventListener("keydown", onKey));
    const outside = document.body.appendChild(document.createElement("input"));
    onTestFinished(() => outside.remove());

    const unlock = lockDrawings();
    fireEvent.keyDown(document.body, { key: "Backspace" });
    expect(onKey).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "}", metaKey: true, shiftKey: true });
    fireEvent.keyDown(outside, { key: "Backspace" });
    expect(onKey).toHaveBeenCalledTimes(2);

    unlock();
    fireEvent.keyDown(document.body, { key: "Backspace" });
    expect(onKey).toHaveBeenCalledTimes(3);
  });

  it("writes the edited one of two views of the same canvas", async () => {
    await renderLoaded();
    await addCard(await renderLoaded());

    let unsaved: string[] = [];
    await act(async () => { unsaved = await saveOpenDrawings(); });

    expect(unsaved).toEqual([]);
    expect(writes()).toEqual([2]);
  });
});
