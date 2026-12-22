import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { NodeDto, EdgeDto, WorkspaceEvent } from "../api/types";
import { applyTopologyDiff } from "./graphDiff";

interface GraphData {
  nodes: Map<string, NodeDto>;
  edges: EdgeDto[];
  workspaceFiles: string[];
}

// The implementation before identity preservation: copies everything and
// mutates the copies. Kept as the oracle for the content of the results.
function oracle(input: GraphData, event: WorkspaceEvent): GraphData {
  const nodes = new Map(input.nodes);
  const edges = [...input.edges];
  const files = [...input.workspaceFiles];
  const key = (e: EdgeDto) => `${e.source}|${e.target}|${e.rel}`;
  switch (event.type) {
    case "node-created":
      nodes.set(event.path, event.node);
      if (!files.includes(event.path)) files.push(event.path);
      return { nodes, edges, workspaceFiles: files };
    case "node-updated":
      nodes.set(event.path, event.node);
      return { nodes, edges, workspaceFiles: files };
    case "node-deleted":
      nodes.delete(event.path);
      return {
        nodes,
        edges: edges.filter((e) => e.source !== event.path && e.target !== event.path),
        workspaceFiles: files.filter((f) => f !== event.path),
      };
    case "edge-created":
      // The old code appended duplicates; the new one skips them. Compare
      // against the intended content.
      return { nodes, edges: edges.some((e) => key(e) === key(event.edge)) ? edges : [...edges, event.edge], workspaceFiles: files };
    case "edge-deleted":
      return { nodes, edges: edges.filter((e) => key(e) !== key(event.edge)), workspaceFiles: files };
    case "topology-changed": {
      for (const p of event.removed_nodes) nodes.delete(p);
      for (const n of event.added_nodes) nodes.set(n.path, n);
      const removedKeys = new Set(event.removed_edges.map(key));
      const seen = new Set<string>();
      const nextEdges = [...edges.filter((e) => !removedKeys.has(key(e))), ...event.added_edges].filter((e) => {
        if (seen.has(key(e))) return false;
        seen.add(key(e));
        return true;
      });
      const removed = new Set(event.removed_nodes);
      const nextFiles = files.filter((f) => !removed.has(f));
      for (const n of event.added_nodes) {
        if (n.note_type !== "folder" && !nextFiles.includes(n.path)) nextFiles.push(n.path);
      }
      return { nodes, edges: nextEdges, workspaceFiles: nextFiles };
    }
    case "files-changed": {
      const listed = new Set(files);
      const removed = new Set(event.removed_files.filter((f) => listed.has(f)));
      const next = files.filter((f) => !removed.has(f));
      for (const f of event.added_files) if (!next.includes(f)) next.push(f);
      return { nodes, edges, workspaceFiles: next };
    }
    default:
      return { nodes, edges, workspaceFiles: files };
  }
}

const PATHS = ["a.md", "b.md", "c.md", "dir/d.md", "dir"];
const arbPath = fc.constantFrom(...PATHS);
const arbFile = fc.constantFrom(...PATHS, "x.csv", "y.log");

// Tags, summary and modified in every shape the backend produces: left out
// (loaded topology), null, empty, filled.
const arbNode: fc.Arbitrary<NodeDto> = fc
  .record({
    path: arbPath,
    title: fc.constantFrom("A", "B"),
    note_type: fc.constantFrom("concept", "question", "folder"),
    tags: fc.constantFrom<"omit" | null | string[]>("omit", null, [], ["t"], ["t", "u"], ["u", "t"]),
    summary: fc.constantFrom<"omit" | null | string>("omit", null, "s"),
    modified: fc.constantFrom<"omit" | null | string>("omit", null, "2026-12-21"),
  })
  .map((r) => {
    const node: Record<string, unknown> = { path: r.path, title: r.title, note_type: r.note_type };
    for (const k of ["tags", "summary", "modified"] as const) if (r[k] !== "omit") node[k] = r[k];
    return node as unknown as NodeDto;
  });

const arbEdge: fc.Arbitrary<EdgeDto> = fc.record({
  source: arbPath,
  target: arbPath,
  rel: fc.constantFrom("related-to", "causes"),
  kind: fc.constantFrom("Explicit", "Implicit"),
});

const arbEvent: fc.Arbitrary<WorkspaceEvent> = fc.oneof(
  fc.record({
    type: fc.constant("topology-changed" as const),
    added_nodes: fc.array(arbNode, { maxLength: 3 }),
    removed_nodes: fc.array(arbPath, { maxLength: 2 }),
    added_edges: fc.array(arbEdge, { maxLength: 3 }),
    removed_edges: fc.array(arbEdge, { maxLength: 3 }),
  }),
  arbNode.map((node) => ({ type: "node-updated" as const, path: node.path, node })),
  arbNode.map((node) => ({ type: "node-created" as const, path: node.path, node })),
  arbPath.map((path) => ({ type: "node-deleted" as const, path })),
  arbEdge.map((edge) => ({ type: "edge-deleted" as const, edge })),
  arbEdge.map((edge) => ({ type: "edge-created" as const, edge })),
  fc.record({
    type: fc.constant("files-changed" as const),
    added_files: fc.array(arbFile, { maxLength: 3 }),
    removed_files: fc.array(arbFile, { maxLength: 3 }),
  }),
);

// A state as loadTopology builds it: unique node paths, unique edge keys,
// unique files.
const arbState: fc.Arbitrary<GraphData> = fc
  .record({
    nodes: fc.uniqueArray(arbNode, { selector: (n) => n.path, maxLength: 5 }),
    edges: fc.uniqueArray(arbEdge, { selector: (e) => `${e.source}|${e.target}|${e.rel}`, maxLength: 5 }),
    files: fc.uniqueArray(arbFile, { maxLength: 6 }),
  })
  .map(({ nodes, edges, files }) => ({ nodes: new Map(nodes.map((n) => [n.path, n])), edges, workspaceFiles: files }));

// Independent of nodeDtoEqual, so a too lenient comparator cannot hide a
// stale node: drop empty values (missing, null, []) and compare the rest.
const isEmpty = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && v.length === 0);
function normalized(nodes: Map<string, NodeDto>) {
  return new Map(
    [...nodes].map(([p, n]) => [p, Object.fromEntries(Object.entries(n).filter(([, v]) => !isEmpty(v)))]),
  );
}

const edgeSet = (edges: EdgeDto[]) => new Set(edges.map((e) => `${e.source}|${e.target}|${e.rel}|${e.kind}`));

describe("applyTopologyDiff properties", () => {
  it("produces the same content as the copying implementation", () => {
    fc.assert(
      fc.property(arbState, fc.array(arbEvent, { minLength: 1, maxLength: 6 }), (initial, events) => {
        let actual = initial;
        let expected = initial;
        for (const event of events) {
          actual = applyTopologyDiff(actual, event);
          expected = oracle(expected, event);
          expect(normalized(actual.nodes)).toEqual(normalized(expected.nodes));
          expect(edgeSet(actual.edges)).toEqual(edgeSet(expected.edges));
          expect(actual.edges).toHaveLength(expected.edges.length);
          expect(new Set(actual.workspaceFiles)).toEqual(new Set(expected.workspaceFiles));
          expect(actual.workspaceFiles).toHaveLength(expected.workspaceFiles.length);
        }
      }),
    );
  });

  it("returns the same references when the same event is applied twice", () => {
    fc.assert(
      fc.property(arbState, arbEvent, (initial, event) => {
        const once = applyTopologyDiff(initial, event);
        const twice = applyTopologyDiff(once, event);
        expect(twice.nodes).toBe(once.nodes);
        expect(twice.edges).toBe(once.edges);
        expect(twice.workspaceFiles).toBe(once.workspaceFiles);
      }),
    );
  });

  it("never mutates its input", () => {
    fc.assert(
      fc.property(arbState, arbEvent, (initial, event) => {
        const before = structuredClone(initial);
        applyTopologyDiff(initial, event);
        expect(initial).toEqual(before);
      }),
    );
  });
});
