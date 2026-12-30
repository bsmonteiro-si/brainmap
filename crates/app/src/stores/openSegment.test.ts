import { describe, it, expect, beforeEach, onTestFinished, vi } from "vitest";
import type { ReadFailure, WorkspaceInfo } from "../api/types";

/** Backend stand-in that keeps the state the real one keeps: which roots are
 * loaded and which one relative paths resolve against. */
const backend = {
  loaded: new Set<string>(),
  activeRoot: null as string | null,
  loads: new Map<string, { resolve: () => void; reject: (e: Error) => void }>(),
  missing: new Set<string>(),
  failures: [] as ReadFailure[],
};

function info(root: string): WorkspaceInfo {
  return { name: root, root, node_count: 1, edge_count: 0, read_failures: backend.failures };
}

const mockApi = {
  openWorkspace: vi.fn((path: string, opts?: { create?: boolean }) => {
    if (backend.missing.has(path) && !opts?.create) return Promise.reject(new Error(`Folder not found: ${path}`));
    if (backend.loaded.has(path)) return Promise.resolve(info(path));
    return new Promise<WorkspaceInfo>((resolve, reject) => {
      backend.loads.set(path, {
        resolve: () => { backend.loaded.add(path); resolve(info(path)); },
        reject,
      });
    });
  }),
  switchWorkspace: vi.fn(async (root: string) => {
    if (!backend.loaded.has(root)) throw new Error(`No workspace open at ${root}`);
    backend.activeRoot = root;
    return info(root);
  }),
  closeWorkspace: vi.fn(async (root: string) => {
    if (!backend.loaded.delete(root)) throw new Error(`No workspace open at ${root}`);
    if (backend.activeRoot === root) backend.activeRoot = null;
  }),
  refreshWorkspace: vi.fn(),
  retryReadFailures: vi.fn(),
  getStats: vi.fn(),
  getGraphTopology: vi.fn(),
  listWorkspaceFiles: vi.fn(),
  listWorkspaceSymlinks: vi.fn(),
  updateNote: vi.fn(),
  readNote: vi.fn(),
};

vi.mock("../api/bridge", () => ({ getAPI: () => Promise.resolve(mockApi) }));
vi.mock("../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

import { useSegmentStore } from "./segmentStore";
import { markSegmentOutdated, segmentIdOfRoot, useWorkspaceStore } from "./workspaceStore";
import { useGraphStore } from "./graphStore";
import { useEditorStore } from "./editorStore";
import { useUndoStore } from "./undoStore";
import { useTabStore } from "./tabStore";
import { useUIStore } from "./uiStore";
import { resolveUnsavedChanges } from "./unsavedChangesPrompt";
import { clearAllCachedState } from "./segmentStateCache";
import { openSegmentByPath, showNeighborSegment } from "./segmentActions";
import { isWritable, registerDrawing } from "./drawingSaves";

const NOTE = {
  path: "a.md", title: "A", note_type: "concept", tags: [], status: null, created: "2026-01-01",
  modified: "2026-01-01", source: null, summary: null, links: [], extra: {}, body: "body",
};
const STATS = { node_count: 1, edge_count: 0, nodes_by_type: {}, edges_by_rel: {}, edges_by_kind: {}, orphan_count: 0 };

const ws = () => useWorkspaceStore.getState();
const seg = () => useSegmentStore.getState();
const idOf = (path: string) => seg().getSegmentByPath(path)!.id;

/** Waits until the backend is asked to load `path`, then ends that load. */
async function finishLoad(path: string, error?: Error) {
  await vi.waitFor(() => expect(backend.loads.has(path)).toBe(true));
  const load = backend.loads.get(path)!;
  backend.loads.delete(path);
  if (error) load.reject(error);
  else load.resolve();
}

async function open(path: string) {
  const opened = openSegmentByPath(path);
  if (!backend.loaded.has(path)) await finishLoad(path);
  return opened;
}

/** Returns the function that closes it. */
function openDialog() {
  const dialog = document.createElement("div");
  dialog.setAttribute("aria-modal", "true");
  document.body.append(dialog);
  onTestFinished(() => dialog.remove());
  return () => dialog.remove();
}

/** Types into a.md, whose saves fail. */
async function editUnsavableNote() {
  mockApi.readNote.mockResolvedValue(NOTE);
  mockApi.updateNote.mockRejectedValue(new Error("could not read a.md: timed out"));
  await useEditorStore.getState().openNote("a.md");
  useEditorStore.getState().updateContent("new");
}

async function answerPrompt(action: "discard" | "cancel") {
  await vi.waitFor(() => expect(useUIStore.getState().unsavableFiles).toEqual(["A"]));
  resolveUnsavedChanges(action);
}

/** What the user sees, what the backend writes to, and the active segment. */
function expectShown(path: string | null) {
  expect(ws().info?.root ?? null).toBe(path);
  if (path) {
    expect(backend.activeRoot).toBe(path);
    expect(seg().activeSegmentId).toBe(idOf(path));
  } else {
    expect(seg().activeSegmentId).toBeNull();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  backend.loaded.clear();
  backend.loads.clear();
  backend.missing.clear();
  backend.activeRoot = null;
  backend.failures = [];
  clearAllCachedState();
  useEditorStore.getState().clear();
  useTabStore.getState().reset();
  useGraphStore.getState().reset();
  useUndoStore.setState({ toastMessage: null });
  useSegmentStore.setState({ segments: [], activeSegmentId: null, openSegmentIds: [] });
  useWorkspaceStore.setState({
    info: null, stats: null, isLoading: false, error: null, switchInProgress: false,
    openingPaths: [], openErrors: {}, dismissedReadFailures: {}, requestedSegmentId: null,
  });
  mockApi.getStats.mockResolvedValue(STATS);
  mockApi.getGraphTopology.mockResolvedValue({ nodes: [], edges: [] });
  mockApi.listWorkspaceFiles.mockResolvedValue([]);
  mockApi.listWorkspaceSymlinks.mockResolvedValue([]);
  for (const path of ["/slow", "/fast", "/other"]) seg().addSegment(path.slice(1), path);
});

describe("opening a segment while another one loads", () => {
  it("keeps the segment opened last when the first load ends later", async () => {
    const slow = openSegmentByPath("/slow");
    await open("/fast");
    expectShown("/fast");
    expect(ws().openingPaths).toEqual(["/slow"]);

    await finishLoad("/slow");

    expect(await slow).toEqual({ status: "superseded" });
    expectShown("/fast");
    expect(ws().openingPaths).toEqual([]);
    expect(seg().openSegmentIds).toContain(idOf("/slow"));
  });

  it("does not show an earlier load while a later one is pending", async () => {
    const slow = openSegmentByPath("/slow");
    const fast = openSegmentByPath("/fast");
    await finishLoad("/slow");
    expect(await slow).toEqual({ status: "superseded" });
    expectShown(null);

    await finishLoad("/fast");
    expect(await fast).toEqual({ status: "opened" });
    expectShown("/fast");
  });

  it("shows a load that ends after the user went back to the home screen", async () => {
    const slow = openSegmentByPath("/slow");
    await open("/fast");
    await ws().closeSegment(idOf("/fast"));
    expectShown(null);
    expect(ws().openingPaths).toEqual(["/slow"]);

    await finishLoad("/slow");

    expect(await slow).toEqual({ status: "opened" });
    expectShown("/slow");
  });

  it("does not take over when home was left again for another segment", async () => {
    await open("/fast");
    const slow = openSegmentByPath("/slow");
    await ws().closeSegment(idOf("/fast"));
    await open("/other");

    await finishLoad("/slow");

    expect(await slow).toEqual({ status: "superseded" });
    expectShown("/other");
  });

  it("opens a segment that is already loaded without waiting", async () => {
    const slow = openSegmentByPath("/slow");
    await open("/fast");
    await finishLoad("/slow");
    await slow;

    await openSegmentByPath("/slow");

    expectShown("/slow");
  });

  it("reports a failed background load without touching the segment on screen", async () => {
    const slow = openSegmentByPath("/slow");
    await open("/fast");

    await finishLoad("/slow", new Error("disk"));

    expect(await slow).toEqual({ status: "failed", error: "Error: disk" });
    expectShown("/fast");
    expect(ws().openErrors).toEqual({ "/slow": "Error: disk" });
    expect(useUndoStore.getState().toastMessage).toContain("disk");
    expect(seg().openSegmentIds).not.toContain(idOf("/slow"));
  });

  it("clears the error of a segment when it is opened again", async () => {
    const failed = openSegmentByPath("/slow");
    await finishLoad("/slow", new Error("disk"));
    await failed;

    await open("/slow");

    expect(ws().openErrors).toEqual({});
    expectShown("/slow");
  });
});

describe("segment tabs", () => {
  const tabs = () => seg().getOpenSegments().map((s) => s.path);
  /** Tabs of the last session, none of them loaded. */
  const restoreTabs = (...paths: string[]) => useSegmentStore.setState({ openSegmentIds: paths.map(idOf) });

  it("shows a tab while the segment loads, and drops it if the load fails", async () => {
    await open("/fast");
    const slow = openSegmentByPath("/slow");
    expect(tabs()).toEqual(["/fast", "/slow"]);

    await finishLoad("/slow", new Error("disk"));
    await slow;

    expect(tabs()).toEqual(["/fast"]);
  });

  it("keeps a restored tab whose folder is missing", async () => {
    await open("/fast");
    restoreTabs("/fast", "/slow");
    backend.missing.add("/slow");

    expect((await openSegmentByPath("/slow")).status).toBe("failed");

    expectShown("/fast");
    expect(tabs()).toEqual(["/fast", "/slow"]);
  });

  it("creates a missing folder only when asked to", async () => {
    backend.missing.add("/slow");
    expect((await openSegmentByPath("/slow")).status).toBe("failed");

    const created = openSegmentByPath("/slow", { create: true });
    await finishLoad("/slow");

    expect(await created).toEqual({ status: "opened" });
  });

  it("goes past a tab that does not load with the keyboard", async () => {
    await open("/other");
    await open("/fast");
    restoreTabs("/fast", "/slow", "/other");
    backend.missing.add("/slow");

    await showNeighborSegment(1);
    expectShown("/fast");
    await showNeighborSegment(1);

    expectShown("/other");
  });

  it("goes to the last tab clicked while another one was being shown", async () => {
    for (const path of ["/other", "/slow", "/fast"]) await open(path);
    let finishStats!: (value: typeof STATS) => void;
    mockApi.getStats.mockReturnValueOnce(new Promise((resolve) => { finishStats = resolve; }));
    const first = openSegmentByPath("/slow");
    await vi.waitFor(() => expect(backend.activeRoot).toBe("/slow"));

    const later = [openSegmentByPath("/fast"), openSegmentByPath("/other")];
    finishStats(STATS);
    await Promise.all([first, ...later]);

    expectShown("/other");
  });

  it.each([["ends", undefined], ["fails", new Error("disk")]])(
    "forgets a segment closed while it was loading, when the load %s", async (_, error) => {
      await open("/fast");
      const slow = openSegmentByPath("/slow");
      await vi.waitFor(() => expect(backend.loads.has("/slow")).toBe(true));
      await ws().closeSegment(idOf("/slow"));
      expect(tabs()).toEqual(["/fast"]);

      await finishLoad("/slow", error);

      expect(await slow).toEqual({ status: "superseded" });
      expectShown("/fast");
      expect(tabs()).toEqual(["/fast"]);
      expect(backend.loaded.has("/slow")).toBe(false);
      expect(ws().openErrors).toEqual({});
      expect(useUndoStore.getState().toastMessage).toBeNull();
    });

  it("stays on the current segment when the user goes back to its tab during a load", async () => {
    await open("/fast");
    const slow = openSegmentByPath("/slow");
    await openSegmentByPath("/fast");

    await finishLoad("/slow");

    expect(await slow).toEqual({ status: "superseded" });
    expectShown("/fast");
    expect(tabs()).toEqual(["/fast", "/slow"]);
  });

  it("goes to the nearest loaded segment when the active one closes", async () => {
    await open("/slow");
    await open("/other");
    await open("/fast");
    // Order: /other, /fast (active), one not loaded, /slow
    seg().addSegment("unloaded", "/unloaded");
    restoreTabs("/other", "/fast", "/unloaded", "/slow");

    await ws().closeSegment(idOf("/fast"));

    expectShown("/slow");
    expect(tabs()).toEqual(["/other", "/unloaded", "/slow"]);
  });

  it("closes at once when the other tabs are not loaded, then opens the nearest", async () => {
    await open("/fast");
    restoreTabs("/other", "/fast", "/slow");

    const closing = ws().closeSegment(idOf("/fast"));
    await vi.waitFor(() => expect(backend.loads.has("/slow")).toBe(true));
    expectShown(null);
    expect(backend.loaded.has("/fast")).toBe(false);
    await finishLoad("/slow");
    await closing;

    expectShown("/slow");
    expect(tabs()).toEqual(["/other", "/slow"]);
  });

  it("still shows the segment the user asked for when another tab closes meanwhile", async () => {
    await open("/other");
    await open("/fast");
    const slow = openSegmentByPath("/slow");
    await ws().closeSegment(idOf("/fast"));
    expectShown("/other");

    await finishLoad("/slow");
    await slow;

    expectShown("/slow");
  });

  it("does not open a neighbor when the user is already waiting for a segment", async () => {
    await open("/fast");
    restoreTabs("/fast", "/other");
    const slow = openSegmentByPath("/slow");

    await ws().closeSegment(idOf("/fast"));
    await finishLoad("/slow");
    await slow;

    expectShown("/slow");
    expect(backend.loads.has("/other")).toBe(false);
  });

  it("does not open a neighbor over a segment that is about to show", async () => {
    await open("/fast");
    restoreTabs("/fast", "/other");
    const slow = openSegmentByPath("/slow");
    await vi.waitFor(() => expect(backend.loads.has("/slow")).toBe(true));
    let finishStats!: (value: typeof STATS) => void;
    mockApi.closeWorkspace.mockImplementationOnce(async (root: string) => {
      backend.loaded.delete(root);
      mockApi.getStats.mockReturnValueOnce(new Promise((resolve) => { finishStats = resolve; }));
      await finishLoad("/slow");
      await vi.waitFor(() => expect(ws().switchInProgress).toBe(true));
    });

    await ws().closeSegment(idOf("/fast"));
    await vi.waitFor(() => expect(finishStats).toBeDefined());
    finishStats(STATS);
    await slow;

    expectShown("/slow");
    expect(backend.loads.has("/other")).toBe(false);
  });

  it("does not take the screen while a dialog of the current segment is open", async () => {
    await open("/fast");
    const slow = openSegmentByPath("/slow");
    const closeDialog = openDialog();
    await finishLoad("/slow");
    await new Promise((r) => setTimeout(r, 150));
    expectShown("/fast");

    closeDialog();
    await slow;

    expectShown("/slow");
  });

  it("shows the segment asked for when its load ends behind the prompt of the one closing", async () => {
    await open("/fast");
    restoreTabs("/fast", "/other");
    await editUnsavableNote();
    const slow = openSegmentByPath("/slow");
    await vi.waitFor(() => expect(backend.loads.has("/slow")).toBe(true));
    const closing = ws().closeSegment(idOf("/fast"));
    await vi.waitFor(() => expect(useUIStore.getState().unsavableFiles).toEqual(["A"]));
    const closeDialog = openDialog();
    await finishLoad("/slow");
    await new Promise((r) => setTimeout(r, 100));

    resolveUnsavedChanges("discard");
    closeDialog();
    await Promise.all([closing, slow]);

    expectShown("/slow");
    expect(backend.loads.has("/other")).toBe(false);
  });

  it.each(["before the switch", "while the drawings are saved"])(
    "keeps a loaded segment waiting for a dialog opened %s", async (when) => {
      await open("/slow");
      await open("/fast");
      let closeDialog = () => {};
      if (when === "before the switch") closeDialog = openDialog();
      else {
        const save = vi.fn(async () => true).mockImplementationOnce(async () => {
          closeDialog = openDialog();
          return true;
        });
        onTestFinished(registerDrawing({ path: "a.canvas", save }));
      }

      const switching = openSegmentByPath("/slow");
      await new Promise((r) => setTimeout(r, 200));
      expectShown("/fast");
      closeDialog();
      await switching;

      expectShown("/slow");
    });

  it("waits for a note save that starts while the drawings are saved", async () => {
    await open("/slow");
    await open("/fast");
    await editUnsavableNote();
    let finishSave!: () => void;
    onTestFinished(registerDrawing({ path: "a.canvas", save: async () => {
      mockApi.updateNote.mockReturnValueOnce(new Promise<void>((resolve) => { finishSave = resolve; }));
      void useEditorStore.getState().saveNote({ background: true });
      return true;
    } }));

    const switching = openSegmentByPath("/slow");
    await vi.waitFor(() => expect(finishSave).toBeDefined());
    await new Promise((r) => setTimeout(r, 100));
    expect(backend.activeRoot).toBe("/fast");

    finishSave();
    await switching;
    expectShown("/slow");
  });

  it("finds a segment by the real path of its folder", async () => {
    mockApi.switchWorkspace.mockImplementationOnce(async () => {
      backend.activeRoot = "/private/fast";
      return info("/private/fast");
    });
    await open("/fast");

    expect(segmentIdOfRoot("/private/fast")).toBe(idOf("/fast"));
    expect(segmentIdOfRoot("/slow")).toBe(idOf("/slow"));
  });

  it("closes a restored tab that was never loaded", async () => {
    await open("/fast");
    restoreTabs("/fast", "/slow");

    await ws().closeSegment(idOf("/slow"));

    expectShown("/fast");
    expect(tabs()).toEqual(["/fast"]);
  });
});

describe("drawings", () => {
  /** A canvas open on screen, whose save has the given result. */
  function openDrawing(saved: boolean) {
    const save = vi.fn(async () => {
      expect(backend.activeRoot).toBe("/fast");
      return saved;
    });
    onTestFinished(registerDrawing({ path: "a.canvas", save }));
    return save;
  }

  it("are saved before the backend moves to another segment", async () => {
    await open("/slow");
    await open("/fast");
    const save = openDrawing(true);

    await openSegmentByPath("/slow");

    expect(save).toHaveBeenCalledOnce();
    expectShown("/slow");
  });

  it("keep the segment on screen when they cannot be saved", async () => {
    await open("/slow");
    await open("/fast");
    openDrawing(false);

    expect((await openSegmentByPath("/slow")).status).toBe("failed");

    expectShown("/fast");
    expect(useUndoStore.getState().toastMessage).toContain("a.canvas");
  });

  it.each([["cancel", "/fast"], ["discard", "/slow"]] as const)(
    "that cannot be saved are asked about when the segment closes (%s)", async (answer, shown) => {
      await open("/slow");
      await open("/fast");
      openDrawing(false);

      const closing = ws().closeSegment(idOf("/fast"));
      await vi.waitFor(() => expect(useUIStore.getState().unsavableFiles).toEqual(["a.canvas"]));
      resolveUnsavedChanges(answer);
      await closing;

      expectShown(shown);
    });

  it("belong to the segment they were opened in", async () => {
    await open("/slow");
    await open("/fast");
    expect(isWritable("/fast")).toBe(true);
    expect(isWritable("/slow")).toBe(false);
  });
});

describe("switching from a segment on screen", () => {
  it("keeps edits made while the next segment loads", async () => {
    await open("/fast");
    const slow = openSegmentByPath("/slow");
    await vi.waitFor(() => expect(backend.loads.has("/slow")).toBe(true));
    expect(ws().switchInProgress).toBe(false);
    useEditorStore.setState({ isUntitledTab: true, editedBody: "typed during the load" });

    await finishLoad("/slow");
    await slow;
    expect(useEditorStore.getState().editedBody).toBeNull();
    await openSegmentByPath("/fast");

    expectShown("/fast");
    expect(useEditorStore.getState().editedBody).toBe("typed during the load");
  });

  it("stays on the segment, in the backend too, when the next one fails to show", async () => {
    await open("/fast");
    mockApi.getStats.mockRejectedValueOnce(new Error("stats failed"));

    const outcome = await open("/slow");

    expect(outcome.status).toBe("failed");
    expectShown("/fast");
    expect(ws().switchInProgress).toBe(false);

    await openSegmentByPath("/slow");
    expect(ws().openErrors).toEqual({});
  });

  it("neither saves nor opens a file during the swap", async () => {
    await open("/fast");
    await editUnsavableNote();
    let finishStats!: (value: typeof STATS) => void;
    const slow = openSegmentByPath("/slow");
    mockApi.getStats.mockReturnValueOnce(new Promise((resolve) => { finishStats = resolve; }));
    await finishLoad("/slow");
    await vi.waitFor(() => expect(backend.activeRoot).toBe("/slow"));

    mockApi.updateNote.mockClear();
    mockApi.readNote.mockClear();
    useEditorStore.getState().setViewMode("raw");
    expect(useEditorStore.getState().viewMode).toBe("edit");
    markSegmentOutdated("/fast");
    expect(await useEditorStore.getState().saveNote({ background: true })).toBe(false);
    await useEditorStore.getState().openNote("b.md");
    await useEditorStore.getState().clearForCustomTab();
    expect(mockApi.updateNote).not.toHaveBeenCalled();
    expect(mockApi.readNote).not.toHaveBeenCalled();

    finishStats(STATS);
    await slow;
    expectShown("/slow");

    // Works again afterwards, and nothing was lost.
    await useEditorStore.getState().openNote("b.md");
    expect(mockApi.readNote).toHaveBeenCalledWith("b.md");
    // The graph of /fast missed an event during the swap.
    mockApi.getGraphTopology.mockClear();
    await openSegmentByPath("/fast");
    expect(mockApi.getGraphTopology).toHaveBeenCalledOnce();
    expect(useEditorStore.getState().editedBody).toBe("new");
  });

  it("waits for a save that is still running before it leaves the segment", async () => {
    await open("/slow");
    await open("/fast");
    await editUnsavableNote();
    let finishSave!: () => void;
    mockApi.updateNote.mockReturnValueOnce(new Promise<void>((resolve) => { finishSave = resolve; }));
    void useEditorStore.getState().saveNote({ background: true });

    const switching = openSegmentByPath("/slow");
    await new Promise((r) => setTimeout(r, 100));
    expect(backend.activeRoot).toBe("/fast");

    finishSave();
    await switching;
    expectShown("/slow");
  });

  it("clears the card's error once a loaded segment is shown", async () => {
    await open("/fast");
    await open("/slow");
    mockApi.switchWorkspace.mockRejectedValueOnce(new Error("gone"));
    await openSegmentByPath("/fast");
    expect(ws().openErrors).toHaveProperty("/fast");

    await openSegmentByPath("/fast");

    expectShown("/fast");
    expect(ws().openErrors).toEqual({});
  });

  it("shows the current read failures of a segment it returns to", async () => {
    await open("/fast");
    await open("/slow");
    backend.failures = [{ path: "a.md", error: "timed out", stale: true }];

    await openSegmentByPath("/fast");

    expect(ws().info?.read_failures).toEqual(backend.failures);
  });
});

describe("closing a segment", () => {
  it("asks before losing edits that cannot be saved, and keeps them on cancel", async () => {
    await open("/fast");
    await editUnsavableNote();

    const closing = ws().closeSegment(idOf("/fast"));
    await answerPrompt("cancel");
    await closing;

    expectShown("/fast");
    expect(useEditorStore.getState().editedBody).toBe("new");
    expect(mockApi.closeWorkspace).not.toHaveBeenCalled();
  });

  it("closes when the user discards the edits", async () => {
    await open("/fast");
    await editUnsavableNote();

    const closing = ws().closeSegment(idOf("/fast"));
    await answerPrompt("discard");
    await closing;

    expectShown(null);
    expect(backend.loaded.has("/fast")).toBe(false);
  });

  it("does not save discarded edits when it moves to the next segment", async () => {
    await open("/slow");
    await open("/fast");
    await editUnsavableNote();

    const closing = ws().closeSegment(idOf("/fast"));
    await vi.waitFor(() => expect(useUIStore.getState().unsavableFiles).toEqual(["A"]));
    mockApi.updateNote.mockClear();
    mockApi.updateNote.mockResolvedValue(undefined);
    resolveUnsavedChanges("discard");
    await closing;

    expectShown("/slow");
    expect(mockApi.updateNote).not.toHaveBeenCalled();
  });

  it("asks about its own edits when another segment takes the screen meanwhile", async () => {
    await open("/fast");
    await editUnsavableNote();
    const slow = openSegmentByPath("/slow");
    let failSave!: (e: Error) => void;
    mockApi.updateNote.mockReturnValueOnce(new Promise((_, reject) => { failSave = reject; }));
    void useEditorStore.getState().saveNote({ background: true });

    const closing = ws().closeSegment(idOf("/fast"));
    await finishLoad("/slow");
    failSave(new Error("timed out"));
    await answerPrompt("cancel");
    await Promise.all([slow, closing]);

    expect(backend.loaded.has("/fast")).toBe(true);
    if (ws().info?.root !== "/fast") await openSegmentByPath("/fast");
    expect(useEditorStore.getState().editedBody).toBe("new");
  });

  it("forgets the read failures dismissed in it", async () => {
    backend.failures = [{ path: "a.md", error: "timed out", stale: false }];
    await open("/fast");
    ws().dismissReadFailures();

    await ws().closeSegment(idOf("/fast"));

    expect(ws().dismissedReadFailures).toEqual({});
  });

  it("asks about unsaved edits in a tab that is not the open one", async () => {
    await open("/fast");
    await editUnsavableNote();
    mockApi.readNote.mockResolvedValue({ ...NOTE, path: "b.md", title: "B" });
    await useEditorStore.getState().openNote("b.md");

    const closing = ws().closeSegment(idOf("/fast"));
    await answerPrompt("cancel");
    await closing;

    expect(useTabStore.getState().getTab("a.md")?.editedBody).toBe("new");
  });

  it.each([["on screen", false], ["in the background", true]])(
    "asks before it drops the text of an untitled tab, %s", async (_, inBackground) => {
      await open("/slow");
      await open("/fast");
      await useEditorStore.getState().openUntitledTab();
      useEditorStore.getState().updateContent("a draft");
      const { title } = useTabStore.getState().tabs[0];
      if (inBackground) await openSegmentByPath("/slow");

      const closing = ws().closeSegment(idOf("/fast"));
      await vi.waitFor(() => expect(useUIStore.getState().unsavableFiles).toEqual([title]));
      resolveUnsavedChanges("cancel");
      await closing;

      expect(backend.loaded.has("/fast")).toBe(true);
      await openSegmentByPath("/fast");
      expect(useEditorStore.getState().editedBody).toBe("a draft");
    });

  it("asks about unsaved edits in a segment in the background", async () => {
    await open("/fast");
    await editUnsavableNote();
    await open("/slow");
    expect(useUndoStore.getState().toastMessage).toContain("could not be saved");

    const closing = ws().closeSegment(idOf("/fast"));
    await answerPrompt("cancel");
    await closing;

    expect(backend.loaded.has("/fast")).toBe(true);
    await openSegmentByPath("/fast");
    expect(useEditorStore.getState().editedBody).toBe("new");
  });

  it("does not lose edits whose save was already running and then failed", async () => {
    await open("/fast");
    await editUnsavableNote();
    let fail!: (e: Error) => void;
    mockApi.updateNote.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    void useEditorStore.getState().saveNote({ background: true });

    const closing = ws().closeSegment(idOf("/fast"));
    fail(new Error("timed out"));
    await answerPrompt("cancel");
    await closing;

    expect(useEditorStore.getState().editedBody).toBe("new");
  });

  it("goes home when the only other open segment was removed", async () => {
    await open("/slow");
    await open("/fast");
    seg().removeSegment(idOf("/slow"));

    await ws().closeSegment(idOf("/fast"));

    expectShown(null);
  });

  it("closes the backend workspace after moving to the next one", async () => {
    await open("/fast");
    await open("/slow");

    await ws().closeSegment(idOf("/slow"));

    expectShown("/fast");
    expect(backend.loaded.has("/slow")).toBe(false);
    expect(seg().openSegmentIds).toEqual([idOf("/fast")]);
  });

  it("stays open when the next segment cannot be shown", async () => {
    await open("/fast");
    await open("/slow");
    mockApi.switchWorkspace.mockRejectedValueOnce(new Error("gone"));

    await ws().closeSegment(idOf("/slow"));

    expectShown("/slow");
    expect(mockApi.closeWorkspace).not.toHaveBeenCalled();
  });
});

describe("refreshing", () => {
  it("does not put its result over a segment opened meanwhile", async () => {
    await open("/fast");
    await open("/slow");
    let finish!: (value: WorkspaceInfo) => void;
    mockApi.refreshWorkspace.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const refresh = ws().refreshSegment();
    await vi.waitFor(() => expect(mockApi.refreshWorkspace).toHaveBeenCalled());
    await openSegmentByPath("/fast");

    finish(info("/slow"));
    await refresh;

    expectShown("/fast");
    expect(ws().isLoading).toBe(false);

    // The snapshot of /slow predates the refresh, so its graph is loaded again.
    mockApi.getGraphTopology.mockClear();
    await openSegmentByPath("/slow");
    expect(mockApi.getGraphTopology).toHaveBeenCalledOnce();
  });

  it("ends normally when a switch that started meanwhile fails", async () => {
    await open("/fast");
    await open("/slow");
    let finish!: (value: WorkspaceInfo) => void;
    mockApi.refreshWorkspace.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const refresh = ws().refreshSegment();
    await vi.waitFor(() => expect(mockApi.refreshWorkspace).toHaveBeenCalled());
    let failSwitch!: (e: Error) => void;
    mockApi.switchWorkspace.mockReturnValueOnce(new Promise((_, reject) => { failSwitch = reject; }));
    const switching = openSegmentByPath("/fast");
    await vi.waitFor(() => expect(mockApi.switchWorkspace).toHaveBeenLastCalledWith("/fast"));

    finish(info("/slow"));
    failSwitch(new Error("gone"));
    await Promise.all([refresh, switching]);

    expectShown("/slow");
    expect(ws().isLoading).toBe(false);
  });

  it("shows again, after a retry, failures that were dismissed", async () => {
    backend.failures = [{ path: "a.md", error: "timed out", stale: false }];
    await open("/fast");
    ws().dismissReadFailures();
    expect(ws().dismissedReadFailures).toHaveProperty("/fast");
    mockApi.retryReadFailures.mockResolvedValue(info("/fast"));

    await ws().retryReadFailures();

    expect(mockApi.refreshWorkspace).not.toHaveBeenCalled();
    expect(ws().dismissedReadFailures).toEqual({});
  });
});
