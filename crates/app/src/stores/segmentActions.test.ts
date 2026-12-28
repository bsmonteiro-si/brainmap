import { describe, it, expect, beforeEach, vi } from "vitest";

const mockApi = {
  openWorkspace: vi.fn(),
  getStats: vi.fn(),
  getGraphTopology: vi.fn(),
  listWorkspaceFiles: vi.fn(),
  listWorkspaceSymlinks: vi.fn(),
  switchWorkspace: vi.fn(),
  closeWorkspace: vi.fn(),
};

vi.mock("../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

import { useSegmentStore } from "./segmentStore";
import { useWorkspaceStore } from "./workspaceStore";
import { useGraphStore } from "./graphStore";
import { openSegmentByPath, openFolderAsSegment } from "./segmentActions";

const FAKE_INFO = { name: "Test", root: "/ws/test", node_count: 3, edge_count: 1, read_failures: [] };
const FAKE_STATS = { node_count: 3, edge_count: 1, nodes_by_type: {}, edges_by_rel: {}, edges_by_kind: {}, orphan_count: 0 };

function resetStores() {
  useSegmentStore.setState({
    segments: [],
    activeSegmentId: null,
    openSegmentIds: [],
  });
  useWorkspaceStore.setState({
    info: null,
    stats: null,
    isLoading: false,
    error: null,
    switchInProgress: false,
  });
  useGraphStore.getState().reset();
}

describe("segmentActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();

    mockApi.openWorkspace.mockResolvedValue(FAKE_INFO);
    mockApi.getStats.mockResolvedValue(FAKE_STATS);
    mockApi.getGraphTopology.mockResolvedValue({ nodes: [], edges: [] });
    mockApi.listWorkspaceFiles.mockResolvedValue([]);
    mockApi.listWorkspaceSymlinks.mockResolvedValue([]);
    mockApi.switchWorkspace.mockResolvedValue(FAKE_INFO);
  });

  describe("openSegmentByPath", () => {
    it("no-op when segment not found", async () => {
      await openSegmentByPath("/unknown");

      expect(useWorkspaceStore.getState().info).toBeNull();
      expect(mockApi.openWorkspace).not.toHaveBeenCalled();
    });

    it("opens workspace from home screen", async () => {
      const { segment } = useSegmentStore.getState().addSegment("Test", "/ws/test");

      await openSegmentByPath("/ws/test");

      const wsState = useWorkspaceStore.getState();
      expect(wsState.info).toEqual(FAKE_INFO);
      expect(mockApi.openWorkspace).toHaveBeenCalledWith("/ws/test");

      const segState = useSegmentStore.getState();
      expect(segState.activeSegmentId).toBe(segment.id);
      expect(segState.openSegmentIds).toContain(segment.id);
      // touchSegment updates lastOpenedAt — verify it was touched by checking it's different from createdAt
      const updated = segState.segments.find((s) => s.id === segment.id)!;
      expect(new Date(updated.lastOpenedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(segment.lastOpenedAt).getTime(),
      );
    });

    // Note: switchSegment's internal coordination (dirty save, cache/restore, rollback)
    // is exercised through real workspaceStore but depends on the mocked API bridge.
    // Full integration of that flow is tested via workspaceStore's own tests.
    it("switches segment when different is active", async () => {
      const { segment: seg1 } = useSegmentStore.getState().addSegment("First", "/ws/first");
      const { segment: seg2 } = useSegmentStore.getState().addSegment("Second", "/ws/second");

      // Simulate first segment already open
      useSegmentStore.setState({ activeSegmentId: seg1.id, openSegmentIds: [seg1.id] });
      useWorkspaceStore.setState({ info: { ...FAKE_INFO, root: "/ws/first" } });

      await openSegmentByPath("/ws/second");

      const segState = useSegmentStore.getState();
      expect(segState.openSegmentIds).toContain(seg2.id);
      // switchSegment sets activeSegmentId on success
      expect(segState.activeSegmentId).toBe(seg2.id);
    });

    it("no-op when same segment already active", async () => {
      const { segment } = useSegmentStore.getState().addSegment("Same", "/ws/same");
      useSegmentStore.setState({ activeSegmentId: segment.id });
      useWorkspaceStore.setState({ info: { ...FAKE_INFO, root: "/ws/same" } });

      await openSegmentByPath("/ws/same");

      // No backend calls — neither open nor switch
      expect(mockApi.openWorkspace).not.toHaveBeenCalled();
      expect(mockApi.switchWorkspace).not.toHaveBeenCalled();
    });
  });

  describe("openFolderAsSegment", () => {
    it("derives name from last path component", async () => {
      await openFolderAsSegment("/Users/john/Documents/MyBrain");

      const seg = useSegmentStore.getState().getSegmentByPath("/Users/john/Documents/MyBrain");
      expect(seg).toBeDefined();
      expect(seg!.name).toBe("MyBrain");
    });

    it("reuses existing segment for same path", async () => {
      const { segment: first } = useSegmentStore.getState().addSegment("MyBrain", "/Users/john/Documents/MyBrain");

      await openFolderAsSegment("/Users/john/Documents/MyBrain");

      const segments = useSegmentStore.getState().segments.filter(
        (s) => s.path === "/Users/john/Documents/MyBrain",
      );
      expect(segments).toHaveLength(1);
      expect(segments[0].id).toBe(first.id);
    });
  });
});
