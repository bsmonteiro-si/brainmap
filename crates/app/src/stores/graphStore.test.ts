import { describe, it, expect, beforeEach, vi } from "vitest";
import type { NodeDto, EdgeDto, WorkspaceEvent } from "../api/types";

const mockApi = {
  getGraphTopology: vi.fn(),
  listWorkspaceFiles: vi.fn(),
  listWorkspaceSymlinks: vi.fn(),
  getNeighbors: vi.fn(),
};

vi.mock("../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

import { useGraphStore } from "./graphStore";

function makeNode(path: string, noteType = "concept"): NodeDto {
  return { path, title: path.replace(".md", ""), note_type: noteType, tags: null, modified: null, summary: null };
}

function makeEdge(source: string, target: string, rel = "related-to"): EdgeDto {
  return { source, target, rel, kind: "explicit" };
}

describe("graphStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Symlink listing is additive; tests rarely care, so default to empty.
    mockApi.listWorkspaceSymlinks.mockResolvedValue([]);
    useGraphStore.getState().reset();
  });

  describe("loadTopology", () => {
    it("populates nodes and edges", async () => {
      mockApi.getGraphTopology.mockResolvedValue({
        nodes: [makeNode("a.md"), makeNode("b.md")],
        edges: [makeEdge("a.md", "b.md")],
      });
      mockApi.listWorkspaceFiles.mockResolvedValue(["a.md", "b.md"]);

      await useGraphStore.getState().loadTopology();

      const state = useGraphStore.getState();
      expect(state.nodes.size).toBe(2);
      expect(state.nodes.get("a.md")?.title).toBe("a");
      expect(state.edges).toHaveLength(1);
      expect(state.workspaceFiles).toEqual(["a.md", "b.md"]);
      expect(state.isLoading).toBe(false);
    });

    it("handles API failure gracefully", async () => {
      mockApi.getGraphTopology.mockRejectedValue(new Error("network error"));
      mockApi.listWorkspaceFiles.mockRejectedValue(new Error("network error"));

      await useGraphStore.getState().loadTopology();

      const state = useGraphStore.getState();
      expect(state.isLoading).toBe(false);
      expect(state.nodes.size).toBe(0);
      expect(state.edges).toHaveLength(0);
    });
  });

  describe("selectNode", () => {
    it("updates selectedNodePath", () => {
      useGraphStore.getState().selectNode("some/path.md");
      expect(useGraphStore.getState().selectedNodePath).toBe("some/path.md");

      useGraphStore.getState().selectNode(null);
      expect(useGraphStore.getState().selectedNodePath).toBeNull();
    });
  });

  describe("applyEvent", () => {
    it("node-created adds node to map", () => {
      const existing = makeNode("a.md");
      useGraphStore.setState({ nodes: new Map([["a.md", existing]]), edges: [], workspaceFiles: ["a.md"] });

      const newNode = makeNode("b.md");
      useGraphStore.getState().applyEvent({ type: "node-created", path: "b.md", node: newNode });

      const state = useGraphStore.getState();
      expect(state.nodes.size).toBe(2);
      expect(state.nodes.get("b.md")).toEqual(newNode);
      expect(state.workspaceFiles).toContain("b.md");
    });

    it("node-updated replaces node in map", () => {
      const original = makeNode("a.md");
      useGraphStore.setState({ nodes: new Map([["a.md", original]]), edges: [], workspaceFiles: ["a.md"] });

      const updated = { ...original, title: "Updated Title", note_type: "person" };
      useGraphStore.getState().applyEvent({ type: "node-updated", path: "a.md", node: updated });

      const state = useGraphStore.getState();
      expect(state.nodes.size).toBe(1);
      expect(state.nodes.get("a.md")?.title).toBe("Updated Title");
      expect(state.nodes.get("a.md")?.note_type).toBe("person");
    });

    it("node-deleted removes node and associated edges", () => {
      const nodeA = makeNode("a.md");
      const nodeB = makeNode("b.md");
      const edge = makeEdge("a.md", "b.md");
      useGraphStore.setState({
        nodes: new Map([["a.md", nodeA], ["b.md", nodeB]]),
        edges: [edge],
        workspaceFiles: ["a.md", "b.md"],
      });

      useGraphStore.getState().applyEvent({ type: "node-deleted", path: "a.md" });

      const state = useGraphStore.getState();
      expect(state.nodes.size).toBe(1);
      expect(state.nodes.has("a.md")).toBe(false);
      expect(state.edges).toHaveLength(0);
      expect(state.workspaceFiles).not.toContain("a.md");
    });

    it("edge-created adds edge", () => {
      useGraphStore.setState({ nodes: new Map(), edges: [], workspaceFiles: [] });

      const edge = makeEdge("a.md", "b.md", "causes");
      useGraphStore.getState().applyEvent({ type: "edge-created", edge });

      expect(useGraphStore.getState().edges).toEqual([edge]);
    });

    it("edge-deleted removes matching edge", () => {
      const edge1 = makeEdge("a.md", "b.md", "causes");
      const edge2 = makeEdge("b.md", "c.md", "supports");
      useGraphStore.setState({ nodes: new Map(), edges: [edge1, edge2], workspaceFiles: [] });

      useGraphStore.getState().applyEvent({ type: "edge-deleted", edge: edge1 });

      const state = useGraphStore.getState();
      expect(state.edges).toHaveLength(1);
      expect(state.edges[0]).toEqual(edge2);
    });

    it("topology-changed batch update", () => {
      const nodeA = makeNode("a.md");
      const nodeB = makeNode("b.md");
      const edgeAB = makeEdge("a.md", "b.md");
      useGraphStore.setState({
        nodes: new Map([["a.md", nodeA], ["b.md", nodeB]]),
        edges: [edgeAB],
        workspaceFiles: ["a.md", "b.md"],
      });

      const nodeC = makeNode("c.md");
      const edgeBC = makeEdge("b.md", "c.md");
      const event: WorkspaceEvent = {
        type: "topology-changed",
        added_nodes: [nodeC],
        removed_nodes: ["a.md"],
        added_edges: [edgeBC],
        removed_edges: [edgeAB],
      };

      useGraphStore.getState().applyEvent(event);

      const state = useGraphStore.getState();
      expect(state.nodes.has("a.md")).toBe(false);
      expect(state.nodes.has("c.md")).toBe(true);
      expect(state.edges).toEqual([edgeBC]);
      expect(state.workspaceFiles).not.toContain("a.md");
      expect(state.workspaceFiles).toContain("c.md");
    });

    it("files-changed updates workspaceFiles", () => {
      useGraphStore.setState({ nodes: new Map(), edges: [], workspaceFiles: ["a.md", "b.md"] });

      useGraphStore.getState().applyEvent({
        type: "files-changed",
        added_files: ["c.md"],
        removed_files: ["a.md"],
      });

      const files = useGraphStore.getState().workspaceFiles;
      expect(files).toContain("b.md");
      expect(files).toContain("c.md");
      expect(files).not.toContain("a.md");
    });

    it("files-changed for already listed files keeps every reference", () => {
      const nodes = new Map([["a.md", makeNode("a.md")]]);
      const edges = [makeEdge("a.md", "a.md")];
      const workspaceFiles = ["a.md", "run.log"];
      useGraphStore.setState({ nodes, edges, workspaceFiles });

      useGraphStore.getState().applyEvent({
        type: "files-changed",
        added_files: ["run.log"],
        removed_files: [],
      });

      const state = useGraphStore.getState();
      expect(state.workspaceFiles).toBe(workspaceFiles);
      expect(state.nodes).toBe(nodes);
      expect(state.edges).toBe(edges);
    });

    it("files-changed with a new file replaces only workspaceFiles", () => {
      const nodes = new Map([["a.md", makeNode("a.md")]]);
      const edges = [makeEdge("a.md", "a.md")];
      const workspaceFiles = ["a.md"];
      useGraphStore.setState({ nodes, edges, workspaceFiles });

      useGraphStore.getState().applyEvent({
        type: "files-changed",
        added_files: ["new.csv"],
        removed_files: [],
      });

      const state = useGraphStore.getState();
      expect(state.workspaceFiles).toEqual(["a.md", "new.csv"]);
      expect(state.nodes).toBe(nodes);
      expect(state.edges).toBe(edges);
    });
  });

  describe("reset", () => {
    it("clears all state", async () => {
      mockApi.getGraphTopology.mockResolvedValue({
        nodes: [makeNode("a.md")],
        edges: [makeEdge("a.md", "a.md")],
      });
      mockApi.listWorkspaceFiles.mockResolvedValue(["a.md"]);
      await useGraphStore.getState().loadTopology();

      useGraphStore.getState().selectNode("a.md");
      expect(useGraphStore.getState().nodes.size).toBe(1);

      useGraphStore.getState().reset();

      const state = useGraphStore.getState();
      expect(state.nodes.size).toBe(0);
      expect(state.edges).toHaveLength(0);
      expect(state.workspaceFiles).toHaveLength(0);
      expect(state.selectedNodePath).toBeNull();
      expect(state.expandedNodes.size).toBe(0);
      expect(state.isLoading).toBe(false);
    });
  });
});

describe("graphStore.applyEvent identity", () => {
  // As get_graph_topology returns it (empty tags, summary, modified omitted).
  const loaded = { path: "a.md", title: "A", note_type: "concept" } as NodeDto;
  // As update_node and the watcher send it.
  const fromEvent: NodeDto = { path: "a.md", title: "A", note_type: "concept", tags: [], modified: null, summary: null };
  const edge: EdgeDto = { source: "a.md", target: "b.md", rel: "related-to", kind: "explicit" };

  beforeEach(() => {
    useGraphStore.getState().reset();
    useGraphStore.setState({
      nodes: new Map([["a.md", loaded], ["b.md", makeNode("b.md")]]),
      edges: [edge],
      workspaceFiles: ["a.md", "b.md", "big.log"],
    });
  });

  function watch() {
    const changed = { nodes: 0, edges: 0, workspaceFiles: 0 };
    const unsub = useGraphStore.subscribe((s, p) => {
      if (s.nodes !== p.nodes) changed.nodes++;
      if (s.edges !== p.edges) changed.edges++;
      if (s.workspaceFiles !== p.workspaceFiles) changed.workspaceFiles++;
    });
    return { changed, unsub };
  }

  it("changes no graph field for a save that changed no node field, but bumps nodeRevision", () => {
    const before = useGraphStore.getState();
    const { changed, unsub } = watch();
    useGraphStore.getState().applyEvent({ type: "topology-changed", added_nodes: [fromEvent], removed_nodes: [], added_edges: [], removed_edges: [] });
    useGraphStore.getState().applyEvent({ type: "node-updated", path: "a.md", node: fromEvent });
    unsub();
    const after = useGraphStore.getState();
    expect(changed).toEqual({ nodes: 0, edges: 0, workspaceFiles: 0 });
    expect(after.nodes).toBe(before.nodes);
    expect(after.edges).toBe(before.edges);
    expect(after.workspaceFiles).toBe(before.workspaceFiles);
    expect(after.nodeRevision).toBe(before.nodeRevision + 2);
  });

  it("replaces only nodes on a title change", () => {
    const before = useGraphStore.getState();
    useGraphStore.getState().applyEvent({ type: "node-updated", path: "a.md", node: { ...fromEvent, title: "New" } });
    const after = useGraphStore.getState();
    expect(after.nodes).not.toBe(before.nodes);
    expect(after.nodes.get("a.md")?.title).toBe("New");
    expect(after.edges).toBe(before.edges);
    expect(after.workspaceFiles).toBe(before.workspaceFiles);
  });

  it("keeps edges when a reload reports the same edges as removed and added", () => {
    const before = useGraphStore.getState();
    useGraphStore.getState().applyEvent({ type: "topology-changed", added_nodes: [], removed_nodes: [], added_edges: [{ ...edge }], removed_edges: [edge] });
    expect(useGraphStore.getState().edges).toBe(before.edges);
    expect(useGraphStore.getState().nodeRevision).toBe(before.nodeRevision);
  });

  it("does not bump nodeRevision for files-changed", () => {
    useGraphStore.getState().applyEvent({ type: "files-changed", added_files: ["big.log"], removed_files: [] });
    expect(useGraphStore.getState().nodeRevision).toBe(0);
  });
});
