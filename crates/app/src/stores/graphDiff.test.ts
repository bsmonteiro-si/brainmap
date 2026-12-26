import { describe, it, expect } from "vitest";
import type { NodeDto, EdgeDto, WorkspaceEvent } from "../api/types";
import { applyFilesChanged, applyTopologyDiff, nodeDtoEqual } from "./graphDiff";

function makeNodes(...items: [string, string, string][]): Map<string, NodeDto> {
  const m = new Map<string, NodeDto>();
  for (const [path, title, note_type] of items) {
    m.set(path, { path, title, note_type, tags: null, modified: null, summary: null });
  }
  return m;
}

function makeEdge(source: string, target: string, rel: string): EdgeDto {
  return { source, target, rel, kind: "Explicit" };
}

function makeState(
  nodes: Map<string, NodeDto> = new Map(),
  edges: EdgeDto[] = [],
  workspaceFiles: string[] = [],
) {
  return { nodes, edges, workspaceFiles };
}

describe("applyTopologyDiff", () => {
  describe("node-created", () => {
    it("adds a new node and workspace file", () => {
      const state = makeState();
      const event: WorkspaceEvent = {
        type: "node-created",
        path: "Concepts/A.md",
        node: { path: "Concepts/A.md", title: "A", note_type: "concept", tags: null, modified: null, summary: null },
      };
      const result = applyTopologyDiff(state, event);
      expect(result.nodes.has("Concepts/A.md")).toBe(true);
      expect(result.workspaceFiles).toContain("Concepts/A.md");
    });

    it("does not duplicate workspace file if already present", () => {
      const state = makeState(new Map(), [], ["Concepts/A.md"]);
      const event: WorkspaceEvent = {
        type: "node-created",
        path: "Concepts/A.md",
        node: { path: "Concepts/A.md", title: "A", note_type: "concept", tags: null, modified: null, summary: null },
      };
      const result = applyTopologyDiff(state, event);
      expect(result.workspaceFiles.filter((f) => f === "Concepts/A.md")).toHaveLength(1);
    });
  });

  describe("node-updated", () => {
    it("replaces the existing node data", () => {
      const state = makeState(makeNodes(["A.md", "Old", "concept"]));
      const event: WorkspaceEvent = {
        type: "node-updated",
        path: "A.md",
        node: { path: "A.md", title: "New", note_type: "book-note", tags: null, modified: null, summary: null },
      };
      const result = applyTopologyDiff(state, event);
      expect(result.nodes.get("A.md")?.title).toBe("New");
      expect(result.nodes.get("A.md")?.note_type).toBe("book-note");
    });

    it("preserves summary and modified from the event payload", () => {
      const state = makeState(makeNodes(["A.md", "Old", "concept"]));
      const event: WorkspaceEvent = {
        type: "node-updated",
        path: "A.md",
        node: { path: "A.md", title: "New", note_type: "concept", tags: null, summary: "A summary", modified: "2026-03-28" },
      };
      const result = applyTopologyDiff(state, event);
      expect(result.nodes.get("A.md")?.summary).toBe("A summary");
      expect(result.nodes.get("A.md")?.modified).toBe("2026-03-28");
    });
  });

  describe("node-deleted", () => {
    it("removes the node, its edges, and its workspace file entry", () => {
      const nodes = makeNodes(["A.md", "A", "concept"], ["B.md", "B", "concept"]);
      const edges = [makeEdge("A.md", "B.md", "related-to"), makeEdge("B.md", "A.md", "supports")];
      const state = makeState(nodes, edges, ["A.md", "B.md"]);

      const event: WorkspaceEvent = { type: "node-deleted", path: "A.md" };
      const result = applyTopologyDiff(state, event);

      expect(result.nodes.has("A.md")).toBe(false);
      expect(result.nodes.has("B.md")).toBe(true);
      expect(result.edges).toHaveLength(0); // both edges touched A.md
      expect(result.workspaceFiles).toEqual(["B.md"]);
    });
  });

  describe("edge-created", () => {
    it("appends the new edge", () => {
      const state = makeState(makeNodes(["A.md", "A", "concept"]));
      const edge = makeEdge("A.md", "B.md", "causes");
      const event: WorkspaceEvent = { type: "edge-created", edge };
      const result = applyTopologyDiff(state, event);
      expect(result.edges).toHaveLength(1);
      expect(result.edges[0]).toEqual(edge);
    });
  });

  describe("edge-deleted", () => {
    it("removes matching edge by source+target+rel", () => {
      const edges = [
        makeEdge("A.md", "B.md", "causes"),
        makeEdge("A.md", "C.md", "supports"),
      ];
      const state = makeState(new Map(), edges);
      const event: WorkspaceEvent = {
        type: "edge-deleted",
        edge: makeEdge("A.md", "B.md", "causes"),
      };
      const result = applyTopologyDiff(state, event);
      expect(result.edges).toHaveLength(1);
      expect(result.edges[0].target).toBe("C.md");
    });
  });

  describe("topology-changed", () => {
    it("handles combined add/remove of nodes and edges", () => {
      const nodes = makeNodes(
        ["A.md", "A", "concept"],
        ["B.md", "B", "concept"],
      );
      const edges = [makeEdge("A.md", "B.md", "related-to")];
      const state = makeState(nodes, edges, ["A.md", "B.md"]);

      const event: WorkspaceEvent = {
        type: "topology-changed",
        added_nodes: [{ path: "C.md", title: "C", note_type: "question", tags: null, modified: null, summary: null }],
        removed_nodes: ["B.md"],
        added_edges: [makeEdge("A.md", "C.md", "leads-to")],
        removed_edges: [makeEdge("A.md", "B.md", "related-to")],
      };
      const result = applyTopologyDiff(state, event);

      expect(result.nodes.has("A.md")).toBe(true);
      expect(result.nodes.has("B.md")).toBe(false);
      expect(result.nodes.has("C.md")).toBe(true);
      expect(result.edges).toHaveLength(1);
      expect(result.edges[0].target).toBe("C.md");
      expect(result.workspaceFiles).toContain("A.md");
      expect(result.workspaceFiles).toContain("C.md");
      expect(result.workspaceFiles).not.toContain("B.md");
    });

    it("does not add folder nodes to workspaceFiles", () => {
      const state = makeState();
      const event: WorkspaceEvent = {
        type: "topology-changed",
        added_nodes: [{ path: "Concepts", title: "Concepts", note_type: "folder", tags: null, modified: null, summary: null }],
        removed_nodes: [],
        added_edges: [],
        removed_edges: [],
      };
      const result = applyTopologyDiff(state, event);
      expect(result.nodes.has("Concepts")).toBe(true);
      expect(result.workspaceFiles).not.toContain("Concepts");
    });
  });

  describe("topology-changed edge dedup", () => {
    it("deduplicates edges after merging added edges", () => {
      const edges = [makeEdge("A.md", "B.md", "causes")];
      const state = makeState(makeNodes(["A.md", "A", "concept"], ["B.md", "B", "concept"]), edges);

      // Simulate command + watcher both emitting the same edge
      const event: WorkspaceEvent = {
        type: "topology-changed",
        added_nodes: [],
        removed_nodes: [],
        added_edges: [makeEdge("A.md", "B.md", "causes")], // duplicate
        removed_edges: [],
      };
      const result = applyTopologyDiff(state, event);
      expect(result.edges).toHaveLength(1);
    });
  });

  describe("topology-changed idempotency", () => {
    it("applying the same event twice yields correct state", () => {
      const state = makeState(makeNodes(["A.md", "A", "concept"]));
      const event: WorkspaceEvent = {
        type: "topology-changed",
        added_nodes: [{ path: "B.md", title: "B", note_type: "concept", tags: null, modified: null, summary: null }],
        removed_nodes: [],
        added_edges: [makeEdge("A.md", "B.md", "related-to")],
        removed_edges: [],
      };

      const result1 = applyTopologyDiff(state, event);
      // Apply again — nodes upsert, edges should not duplicate
      const result2 = applyTopologyDiff(
        { nodes: new Map(result1.nodes), edges: [...result1.edges], workspaceFiles: [...result1.workspaceFiles] },
        event,
      );
      expect(result2.nodes.size).toBe(2);
      expect(result2.edges).toHaveLength(1);
      expect(result2.workspaceFiles.filter((f) => f === "B.md")).toHaveLength(1);
    });
  });

  describe("files-changed", () => {
    it("adds new files to workspaceFiles", () => {
      const state = makeState(new Map(), [], ["A.md"]);
      const event: WorkspaceEvent = {
        type: "files-changed",
        added_files: ["readme.txt", "data.json"],
        removed_files: [],
      };
      const result = applyTopologyDiff(state, event);
      expect(result.workspaceFiles).toEqual(["A.md", "readme.txt", "data.json"]);
    });

    it("removes files from workspaceFiles", () => {
      const state = makeState(new Map(), [], ["A.md", "readme.txt", "data.json"]);
      const event: WorkspaceEvent = {
        type: "files-changed",
        added_files: [],
        removed_files: ["readme.txt"],
      };
      const result = applyTopologyDiff(state, event);
      expect(result.workspaceFiles).toEqual(["A.md", "data.json"]);
    });

    it("does not duplicate files already present", () => {
      const state = makeState(new Map(), [], ["readme.txt"]);
      const event: WorkspaceEvent = {
        type: "files-changed",
        added_files: ["readme.txt"],
        removed_files: [],
      };
      const result = applyTopologyDiff(state, event);
      expect(result.workspaceFiles).toEqual(["readme.txt"]);
    });

    it("does not modify nodes or edges", () => {
      const nodes = makeNodes(["A.md", "A", "concept"]);
      const edges = [makeEdge("A.md", "B.md", "causes")];
      const state = makeState(nodes, edges, ["A.md"]);
      const event: WorkspaceEvent = {
        type: "files-changed",
        added_files: ["data.json"],
        removed_files: [],
      };
      const result = applyTopologyDiff(state, event);
      expect(result.nodes.size).toBe(1);
      expect(result.edges).toHaveLength(1);
    });
  });

  describe("applyFilesChanged", () => {
    it("returns the same array when only existing files were modified", () => {
      const files = ["a.log", "b.csv"];
      expect(applyFilesChanged(files, ["a.log", "b.csv"], [])).toBe(files);
    });

    it("returns the same array when an unknown path is removed", () => {
      const files = ["a.log"];
      expect(applyFilesChanged(files, [], ["never-listed/node_modules"])).toBe(files);
    });

    it("returns the same array for an empty event", () => {
      const files = ["a.log"];
      expect(applyFilesChanged(files, [], [])).toBe(files);
    });

    it("appends new paths once and leaves the input untouched", () => {
      const files = ["a.log"];
      const next = applyFilesChanged(files, ["b.csv", "b.csv", "a.log"], []);
      expect(next).toEqual(["a.log", "b.csv"]);
      expect(next).not.toBe(files);
      expect(files).toEqual(["a.log"]);
    });

    it("removes listed paths and leaves the input untouched", () => {
      const files = ["a.log", "b.csv", "c.txt"];
      const next = applyFilesChanged(files, [], ["b.csv"]);
      expect(next).toEqual(["a.log", "c.txt"]);
      expect(files).toEqual(["a.log", "b.csv", "c.txt"]);
    });

    it("keeps a path that is both removed and added", () => {
      const next = applyFilesChanged(["a.log", "b.csv"], ["a.log"], ["a.log"]);
      expect([...next].sort()).toEqual(["a.log", "b.csv"]);
    });

    it("adds a path that is both removed and added but was not listed", () => {
      expect(applyFilesChanged(["a.log"], ["new.txt"], ["new.txt"])).toEqual(["a.log", "new.txt"]);
    });
  });

  describe("unknown event type", () => {
    it("returns state unchanged", () => {
      const state = makeState(makeNodes(["A.md", "A", "concept"]));
      const result = applyTopologyDiff(state, { type: "unknown" } as unknown as WorkspaceEvent);
      expect(result.nodes.size).toBe(1);
    });
  });
});

// A note as get_graph_topology returns it: empty tags, summary and modified are
// left out of the JSON.
function loadedNode(path: string, title: string): NodeDto {
  return { path, title, note_type: "concept" } as NodeDto;
}

// The same note as update_node and the watcher send it.
function eventNode(path: string, title: string): NodeDto {
  return { path, title, note_type: "concept", tags: [], modified: null, summary: null };
}

function topology(partial: Partial<Extract<WorkspaceEvent, { type: "topology-changed" }>>): WorkspaceEvent {
  return { type: "topology-changed", added_nodes: [], removed_nodes: [], added_edges: [], removed_edges: [], ...partial };
}

describe("nodeDtoEqual", () => {
  it("treats a loaded node and the same node from an event as equal", () => {
    expect(nodeDtoEqual(loadedNode("a.md", "A"), eventNode("a.md", "A"))).toBe(true);
  });

  it("treats a different tag order as a change", () => {
    const a = { ...eventNode("a.md", "A"), tags: ["x", "y"] };
    const b = { ...eventNode("a.md", "A"), tags: ["y", "x"] };
    expect(nodeDtoEqual(a, b)).toBe(false);
    expect(nodeDtoEqual(a, { ...a, tags: ["x", "y"] })).toBe(true);
  });

  it("detects a change in every field, including fields added later", () => {
    const base: Required<NodeDto> = {
      path: "a.md", title: "A", note_type: "concept", tags: ["x"], modified: "2026-12-21", summary: "s",
    };
    const changed: { [K in keyof Required<NodeDto>]: Required<NodeDto>[K] } = {
      path: "b.md", title: "B", note_type: "question", tags: ["y"], modified: "2026-12-22", summary: "t",
    };
    for (const key of Object.keys(base) as (keyof NodeDto)[]) {
      expect(nodeDtoEqual(base, { ...base, [key]: changed[key] })).toBe(false);
    }
    const withNewField = { ...base, status: "draft" } as unknown as NodeDto;
    expect(nodeDtoEqual(base, withNewField)).toBe(false);
  });
});

describe("applyTopologyDiff identity", () => {
  const edgeAB = makeEdge("a.md", "b.md", "related-to");

  function graph() {
    return makeState(
      new Map([["a.md", loadedNode("a.md", "A")], ["b.md", loadedNode("b.md", "B")]]),
      [edgeAB],
      ["a.md", "b.md", "data.csv"],
    );
  }

  it("keeps all three references for a save that changed no node field", () => {
    const state = graph();
    const result = applyTopologyDiff(state, topology({ added_nodes: [eventNode("a.md", "A")] }));
    expect(result.nodes).toBe(state.nodes);
    expect(result.edges).toBe(state.edges);
    expect(result.workspaceFiles).toBe(state.workspaceFiles);
  });

  it("replaces only nodes on a title change and leaves the input untouched", () => {
    const state = graph();
    const result = applyTopologyDiff(state, topology({ added_nodes: [eventNode("a.md", "Renamed")] }));
    expect(result.nodes).not.toBe(state.nodes);
    expect(result.nodes.get("a.md")?.title).toBe("Renamed");
    expect(state.nodes.get("a.md")?.title).toBe("A");
    expect(result.edges).toBe(state.edges);
    expect(result.workspaceFiles).toBe(state.workspaceFiles);
  });

  it("keeps edges when a reload reports the same edges as removed and added", () => {
    const state = graph();
    const result = applyTopologyDiff(state, topology({ removed_edges: [edgeAB], added_edges: [{ ...edgeAB }] }));
    expect(result.edges).toBe(state.edges);
  });

  it("takes the new kind of an edge removed and re-added with another kind", () => {
    const state = graph();
    const result = applyTopologyDiff(state, topology({ removed_edges: [edgeAB], added_edges: [{ ...edgeAB, kind: "Implicit" }] }));
    expect(result.edges).not.toBe(state.edges);
    expect(result.edges).toEqual([{ ...edgeAB, kind: "Implicit" }]);
    expect(state.edges).toEqual([edgeAB]);
  });

  it("keeps nodes and files when a node is removed and re-added unchanged", () => {
    const state = graph();
    const result = applyTopologyDiff(state, topology({ removed_nodes: ["a.md"], added_nodes: [eventNode("a.md", "A")] }));
    expect(result.nodes).toBe(state.nodes);
    expect(result.workspaceFiles).toBe(state.workspaceFiles);
  });

  it("lists a new note but not a new folder node", () => {
    const state = graph();
    const withNote = applyTopologyDiff(state, topology({ added_nodes: [eventNode("c.md", "C")] }));
    expect(withNote.workspaceFiles).toEqual(["a.md", "b.md", "data.csv", "c.md"]);
    const folder: NodeDto = { path: "dir", title: "dir", note_type: "folder", tags: null, modified: null, summary: null };
    const withFolder = applyTopologyDiff(state, topology({ added_nodes: [folder] }));
    expect(withFolder.nodes.has("dir")).toBe(true);
    expect(withFolder.workspaceFiles).toBe(state.workspaceFiles);
  });

  it("keeps references for node-updated with an equal node", () => {
    const state = graph();
    const result = applyTopologyDiff(state, { type: "node-updated", path: "a.md", node: eventNode("a.md", "A") });
    expect(result.nodes).toBe(state.nodes);
  });

  it("keeps references when node-deleted, edge-deleted and edge-created change nothing", () => {
    const state = graph();
    expect(applyTopologyDiff(state, { type: "node-deleted", path: "zzz.md" })).toEqual(state);
    const deleted = applyTopologyDiff(state, { type: "node-deleted", path: "zzz.md" });
    expect(deleted.nodes).toBe(state.nodes);
    expect(deleted.edges).toBe(state.edges);
    expect(deleted.workspaceFiles).toBe(state.workspaceFiles);
    expect(applyTopologyDiff(state, { type: "edge-deleted", edge: makeEdge("x.md", "y.md", "causes") }).edges).toBe(state.edges);
    expect(applyTopologyDiff(state, { type: "edge-created", edge: { ...edgeAB } }).edges).toBe(state.edges);
  });

  it("does not duplicate an edge created twice", () => {
    const state = graph();
    const edge = makeEdge("b.md", "a.md", "causes");
    const once = applyTopologyDiff(state, { type: "edge-created", edge });
    const twice = applyTopologyDiff(once, { type: "edge-created", edge });
    expect(twice.edges).toBe(once.edges);
    expect(twice.edges).toHaveLength(2);
    expect(state.edges).toHaveLength(1);
  });

  it("keeps a file listed in place when an event both removes and adds it", () => {
    const files = ["a.md", "b.csv", "c.log"];
    expect(applyFilesChanged(files, ["b.csv"], ["b.csv"])).toBe(files);
  });
});
