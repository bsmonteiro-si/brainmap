import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useTabStore } from "../../stores/tabStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { saveOpenDrawings } from "../../stores/drawingSaves";
import { ExcalidrawEditor } from "./ExcalidrawEditor";

// Mock Excalidraw module
vi.mock("@excalidraw/excalidraw", () => ({
  Excalidraw: (props: Record<string, unknown>) => {
    // Store props so tests can trigger onChange
    (globalThis as Record<string, unknown>).__excalidrawProps = props;
    return null;
  },
}));

// Mock API bridge
const mockReadPlainFile = vi.fn();
const mockWritePlainFile = vi.fn();
vi.mock("../../api/bridge", () => ({
  getAPI: () =>
    Promise.resolve({
      readPlainFile: mockReadPlainFile,
      writePlainFile: mockWritePlainFile,
    }),
}));

// Mock logger
vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

describe("ExcalidrawEditor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useTabStore.getState().reset();
    mockReadPlainFile.mockReset();
    mockWritePlainFile.mockReset();
    (globalThis as Record<string, unknown>).__excalidrawProps = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("tab kind 'excalidraw' is accepted by openTab", () => {
    useTabStore.getState().openTab("test.excalidraw", "excalidraw", "test.excalidraw", null);
    const tab = useTabStore.getState().getTab("test.excalidraw");
    expect(tab).toBeDefined();
    expect(tab!.kind).toBe("excalidraw");
  });

  it("createFreshTab supports excalidraw kind", () => {
    useTabStore.getState().openTab("a.excalidraw", "excalidraw", "a.excalidraw", null);
    const tab = useTabStore.getState().getTab("a.excalidraw");
    expect(tab!.editedBody).toBeNull();
    expect(tab!.isDirty).toBe(false);
    expect(tab!.viewMode).toBe("edit");
  });

  it("updateTabState sets isDirty for excalidraw tabs", () => {
    useTabStore.getState().openTab("d.excalidraw", "excalidraw", "d.excalidraw", null);
    useTabStore.getState().updateTabState("d.excalidraw", { isDirty: true });
    const tab = useTabStore.getState().getTab("d.excalidraw");
    expect(tab!.isDirty).toBe(true);
  });

  it("closeTab removes excalidraw tab", () => {
    useTabStore.getState().openTab("c.excalidraw", "excalidraw", "c.excalidraw", null);
    expect(useTabStore.getState().tabs).toHaveLength(1);
    useTabStore.getState().closeTab("c.excalidraw");
    expect(useTabStore.getState().tabs).toHaveLength(0);
  });
});

describe("ExcalidrawEditor and segment switches", () => {
  const FILE = { path: "d.excalidraw", binary: false, body: JSON.stringify({ elements: [], files: {} }) };
  const draw = (id: string) => act(() => {
    const props = (globalThis as Record<string, unknown>).__excalidrawProps as { onChange: (...args: unknown[]) => void };
    props.onChange([{ id }], {}, {});
  });
  const written = () => mockWritePlainFile.mock.calls.map(([, json]) => JSON.parse(json).elements[0].id);
  const show = (root: string) => useWorkspaceStore.setState({
    info: { name: root, root, node_count: 0, edge_count: 0, read_failures: [] },
  });

  beforeEach(async () => {
    (globalThis as Record<string, unknown>).__excalidrawProps = undefined;
    mockReadPlainFile.mockReset().mockResolvedValue(FILE);
    mockWritePlainFile.mockReset().mockResolvedValue(undefined);
    show("/a");
    render(<ExcalidrawEditor path="d.excalidraw" />);
    await waitFor(() => expect((globalThis as Record<string, unknown>).__excalidrawProps).toBeDefined());
  });
  afterEach(() => {
    cleanup();
    useWorkspaceStore.setState({ info: null });
  });

  it("saves at once, also what is drawn while the save runs", async () => {
    let finish!: () => void;
    mockWritePlainFile.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    draw("one");
    const saving = saveOpenDrawings();
    await waitFor(() => expect(written()).toEqual(["one"]));
    draw("two");
    finish();

    expect(await saving).toEqual([]);
    expect(written()).toEqual(["one", "two"]);
  });

  it("reports a drawing that could not be saved, and tries again the next time", async () => {
    mockWritePlainFile.mockRejectedValueOnce(new Error("disk"));
    draw("one");
    expect(await saveOpenDrawings()).toEqual(["d.excalidraw"]);
    expect(await saveOpenDrawings()).toEqual([]);
    expect(written()).toEqual(["one", "one"]);
  });

  it("does not write into the segment that replaced its own, and loads the file of that one", async () => {
    draw("one");
    act(() => show("/b"));
    await waitFor(() => expect(mockReadPlainFile).toHaveBeenCalledTimes(2));
    expect(mockWritePlainFile).not.toHaveBeenCalled();
    expect(await saveOpenDrawings()).toEqual([]);
  });

  it("takes the focus from a text being typed, which commits it", async () => {
    const text = document.createElement("textarea");
    text.onblur = () => draw("typed");
    document.querySelector(".excalidraw-container")!.append(text);
    text.focus();

    await saveOpenDrawings();

    expect(written()).toEqual(["typed"]);
  });
});

describe("ExcalidrawEditor tab routing", () => {
  beforeEach(() => {
    useTabStore.getState().reset();
  });

  it("navigateToActiveTab handles excalidraw tabs via clearForCustomTab", async () => {
    // This tests that tabActions.ts handles excalidraw tabs by calling clearForCustomTab
    // instead of falling through to openPlainFile
    const { useEditorStore } = await import("../../stores/editorStore");
    const clearSpy = vi.spyOn(useEditorStore.getState(), "clearForCustomTab");

    useTabStore.getState().openTab("test.excalidraw", "excalidraw", "test.excalidraw", null);

    const { closeTabAndNavigateNext } = await import("../../stores/tabActions");
    // Open a second tab so closing the first navigates to the excalidraw one
    useTabStore.getState().openTab("other.md", "note", "Other", "concept");
    useTabStore.getState().activateTab("other.md");

    // Close the note tab — should navigate to excalidraw tab
    closeTabAndNavigateNext("other.md");

    // clearForCustomTab should have been called (since next tab is excalidraw)
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});
