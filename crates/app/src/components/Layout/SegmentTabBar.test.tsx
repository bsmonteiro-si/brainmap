import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const INFO = (root: string) => ({ name: root, root, node_count: 0, edge_count: 0, read_failures: [] });
const mockApi = {
  openWorkspace: vi.fn(async (path: string) => INFO(path)),
  switchWorkspace: vi.fn(async (root: string) => INFO(root)),
  closeWorkspace: vi.fn(async () => {}),
  getStats: vi.fn(async () => ({ node_count: 0, edge_count: 0, nodes_by_type: {}, edges_by_rel: {}, edges_by_kind: {}, orphan_count: 0 })),
  getGraphTopology: vi.fn(async () => ({ nodes: [], edges: [] })),
  listWorkspaceFiles: vi.fn(async () => []),
  listWorkspaceSymlinks: vi.fn(async () => []),
};
const pickFolder = vi.fn();
vi.mock("../../api/bridge", () => ({ getAPI: () => Promise.resolve(mockApi) }));
vi.mock("../../api/pickFolder", () => ({ pickFolder: () => pickFolder() }));
vi.mock("../../utils/logger", () => ({ log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } }));

import { SegmentTabBar } from "./SegmentTabBar";
import { useSegmentStore } from "../../stores/segmentStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { clearAllCachedState } from "../../stores/segmentStateCache";

const seg = () => useSegmentStore.getState();
const names = () => seg().getOpenSegments().map((s) => s.name);
const tab = (name: RegExp) => screen.getByRole("tab", { name });

/** One tab per name, the first one on screen and the others not loaded. */
function renderTabs(...tabNames: string[]) {
  const ids = tabNames.map((name) => seg().addSegment(name, `/${name}`).segment.id);
  useSegmentStore.setState({ openSegmentIds: ids, activeSegmentId: ids[0] });
  useWorkspaceStore.setState({ info: INFO(`/${tabNames[0]}`) });
  render(<header className="header-bar"><SegmentTabBar /></header>);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  clearAllCachedState();
  useSegmentStore.setState({ segments: [], activeSegmentId: null, openSegmentIds: [] });
  useWorkspaceStore.setState({ info: null, openingPaths: [], openErrors: {}, switchInProgress: false, requestedSegmentId: null });
});

describe("SegmentTabBar", () => {
  it("has a tab per open segment, also when there is only one", () => {
    renderTabs("one");
    expect(screen.getAllByRole("tab")).toHaveLength(1);

    act(() => seg().addOpenSegment(seg().addSegment("two", "/two").segment.id));

    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Oone", "Ttwo"]);
    expect(tab(/one/).getAttribute("aria-selected")).toBe("true");
  });

  it("opens the menu from the active tab and switches from it", async () => {
    renderTabs("one", "two");
    const trigger = screen.getByRole("button", { name: "Segments" });
    expect(tab(/one/).contains(trigger)).toBe(true);
    fireEvent.click(trigger);

    fireEvent.click(screen.getByText("/two"));

    await waitFor(() => expect(tab(/two/).getAttribute("aria-selected")).toBe("true"));
    expect(screen.queryByText("Create Folder as Segment")).toBeNull();
  });

  it.each([
    ["a second click", () => {
      const trigger = screen.getByRole("button", { name: "Segments" });
      fireEvent.mouseDown(trigger);
      fireEvent.click(trigger);
    }],
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
    // Tauri stops a press on a drag region at the document.
    ["a press elsewhere that does not bubble", () => {
      const region = document.body.appendChild(document.createElement("div"));
      region.addEventListener("mousedown", (e) => e.stopPropagation());
      fireEvent.mouseDown(region);
      region.remove();
    }],
  ])("closes the menu with %s", (_, close) => {
    renderTabs("one", "two");
    fireEvent.click(screen.getByRole("button", { name: "Segments" }));
    expect(screen.getByText("Create Folder as Segment")).toBeTruthy();
    close();
    expect(screen.queryByText("Create Folder as Segment")).toBeNull();
  });

  it("creates a folder as a segment from the menu", async () => {
    renderTabs("one");
    fireEvent.click(screen.getByRole("button", { name: "Segments" }));
    fireEvent.click(screen.getByText("Create Folder as Segment"));
    const path = screen.getByPlaceholderText("/path/to/folder");
    fireEvent.change(path, { target: { value: "/docs/new" } });
    fireEvent.keyDown(path, { key: "Enter" });

    await waitFor(() => expect(names()).toEqual(["one", "new"]));
    expect(mockApi.openWorkspace).toHaveBeenCalledWith("/docs/new", { create: true });
  });

  it("shows the segment of the clicked tab", async () => {
    renderTabs("one", "two");
    fireEvent.click(tab(/two/));
    await waitFor(() => expect(tab(/two/).getAttribute("aria-selected")).toBe("true"));
    expect(useWorkspaceStore.getState().info?.root).toBe("/two");
  });

  it("marks a tab whose segment is loading", () => {
    renderTabs("one", "two");
    act(() => useWorkspaceStore.setState({ openingPaths: ["/two"] }));
    expect(tab(/two/).textContent).toContain("Opening…");
    expect(tab(/one/).textContent).not.toContain("Opening…");
  });

  it.each([
    ["the close button", () => fireEvent.click(screen.getByRole("button", { name: 'Close segment "two"' }))],
    ["a middle click", () => fireEvent(tab(/two/), new MouseEvent("auxclick", { button: 1, bubbles: true }))],
  ])("closes a tab with %s and stays on the current one", async (_, close) => {
    renderTabs("one", "two", "three");
    close();
    await waitFor(() => expect(names()).toEqual(["one", "three"]));
    expect(mockApi.openWorkspace).not.toHaveBeenCalled();
    expect(tab(/one/).getAttribute("aria-selected")).toBe("true");
  });

  it("reorders tabs by dragging", () => {
    renderTabs("one", "two", "three");
    fireEvent.mouseDown(tab(/one/), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(tab(/three/), { buttons: 1, clientX: 200, clientY: 10 });
    fireEvent.mouseUp(tab(/three/));
    expect(names()).toEqual(["two", "three", "one"]);
  });

  it("opens another folder in a new tab", async () => {
    pickFolder.mockResolvedValue("/docs/notes");
    renderTabs("one", "two");
    fireEvent.click(screen.getByRole("button", { name: "Open folder as segment" }));
    await waitFor(() => expect(tab(/notes/).getAttribute("aria-selected")).toBe("true"));
    expect(names()).toEqual(["one", "two", "notes"]);
  });
});
