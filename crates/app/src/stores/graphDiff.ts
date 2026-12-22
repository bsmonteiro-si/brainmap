/**
 * Pure functions for applying workspace events to graph state.
 *
 * Used by both graphStore.applyEvent (for live updates) and
 * segmentStateCache.applyEventToSnapshot (for background segments).
 *
 * Identity is part of the contract: every function here returns the input
 * Map or array when its content does not change. Subscribers of graphStore
 * (file tree, graph view, dialogs) recompute on a new identity, and on a large
 * workspace that costs seconds. A note save emits a topology-changed event
 * whose node usually equals the stored one, so it must change nothing.
 */

import type { NodeDto, EdgeDto, WorkspaceEvent } from "../api/types";

interface GraphData {
  nodes: Map<string, NodeDto>;
  edges: EdgeDto[];
  workspaceFiles: string[];
}

const SET_THRESHOLD = 8;

/**
 * Apply a `files-changed` event to the workspace file list.
 *
 * Returns the SAME array when nothing is added or removed. The watcher reports
 * every modified file in `added`, so most events change nothing, and a new
 * array identity makes every subscriber rebuild (the file tree walks the whole
 * list). Callers rely on the identity to skip that work. A path both removed
 * and added stays listed where it is.
 */
export function applyFilesChanged(files: string[], added: string[], removed: string[]): string[] {
  if (removed.length === 0 && added.length === 0) return files;
  // A note save names one path: scanning the list is cheaper than building a
  // Set of every file (about 3.5 ms for 62,000 paths).
  const fewPaths = added.length + removed.length <= SET_THRESHOLD;
  const fileSet = fewPaths ? null : new Set(files);
  const isListed = (p: string) => (fileSet ? fileSet.has(p) : files.includes(p));
  const addedSet = new Set(added);
  const toRemove = new Set(removed.filter((p) => isListed(p) && !addedSet.has(p)));
  const toAdd: string[] = [];
  const seen = new Set<string>();
  for (const p of added) {
    if (isListed(p) || seen.has(p)) continue;
    seen.add(p);
    toAdd.push(p);
  }
  if (toRemove.size === 0 && toAdd.length === 0) return files;
  const next = toRemove.size === 0 ? [...files] : files.filter((f) => !toRemove.has(f));
  for (const p of toAdd) next.push(p);
  return next;
}

/** Missing, null and an empty array all mean "no value" in a NodeDto. */
function isEmptyValue(v: unknown): boolean {
  return v === undefined || v === null || (Array.isArray(v) && v.length === 0);
}

/**
 * Whether two nodes carry the same data.
 *
 * Compares the union of both objects' keys, so a field added to the generated
 * NodeDto is compared too. Nodes loaded by get_graph_topology omit empty
 * tags, summary and modified, while event payloads send `tags: []` and
 * `null`, so missing, null and [] are equal. Arrays compare item by item,
 * order included.
 */
export function nodeDtoEqual(a: NodeDto, b: NodeDto): boolean {
  if (a === b) return true;
  const ra = a as unknown as Record<string, unknown>;
  const rb = b as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
    const x = ra[key];
    const y = rb[key];
    if (x === y || (isEmptyValue(x) && isEmptyValue(y))) continue;
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i])) continue;
    return false;
  }
  return true;
}

function edgeKey(e: EdgeDto): string {
  return `${e.source}|${e.target}|${e.rel}`;
}

/** `next` unless it holds the same nodes as `prev`, in which case `prev`. */
function keepNodesIfEqual(prev: Map<string, NodeDto>, next: Map<string, NodeDto>): Map<string, NodeDto> {
  if (next.size !== prev.size) return next;
  for (const [path, node] of next) {
    const old = prev.get(path);
    if (!old || !nodeDtoEqual(old, node)) return next;
  }
  return prev;
}

/** `next` unless it holds the same edges as `prev` (any order), in which case `prev`. */
function keepEdgesIfEqual(prev: EdgeDto[], next: EdgeDto[]): EdgeDto[] {
  if (next.length !== prev.length) return next;
  const kinds = new Map<string, string>();
  for (const e of prev) kinds.set(edgeKey(e), e.kind);
  // A duplicate in `prev` means `next` (deduplicated) differs from it.
  if (kinds.size !== prev.length) return next;
  for (const e of next) {
    if (kinds.get(edgeKey(e)) !== e.kind) return next;
  }
  return prev;
}

/** Remove then add nodes; the same Map when the result holds equal nodes. */
function applyNodeChanges(nodes: Map<string, NodeDto>, removed: string[], added: NodeDto[]): Map<string, NodeDto> {
  if (removed.length === 0 && added.length === 0) return nodes;
  const candidate = new Map(nodes);
  for (const path of removed) candidate.delete(path);
  for (const n of added) candidate.set(n.path, n);
  return keepNodesIfEqual(nodes, candidate);
}

/**
 * Remove then append edges, deduplicated by key with the first edge winning
 * (safety net for a double emit from command and watcher). The same array
 * when the result holds the same edges.
 */
function applyEdgeChanges(edges: EdgeDto[], removed: EdgeDto[], added: EdgeDto[]): EdgeDto[] {
  if (removed.length === 0 && added.length === 0) return edges;
  const removedKeys = new Set(removed.map(edgeKey));
  const seen = new Set<string>();
  const candidate: EdgeDto[] = [];
  for (const e of [...edges.filter((x) => !removedKeys.has(edgeKey(x))), ...added]) {
    const key = edgeKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    candidate.push(e);
  }
  return keepEdgesIfEqual(edges, candidate);
}

/**
 * Apply a workspace event to graph data. Never mutates the input; each of
 * `nodes`, `edges` and `workspaceFiles` in the result is the input reference
 * when its content did not change.
 */
export function applyTopologyDiff(state: GraphData, event: WorkspaceEvent): GraphData {
  const { nodes, edges, workspaceFiles } = state;

  switch (event.type) {
    case "node-created":
    case "node-updated": {
      const old = nodes.get(event.path);
      const nextNodes = old && nodeDtoEqual(old, event.node) ? nodes : new Map(nodes).set(event.path, event.node);
      // node-created lists the path; only the mock bridge sends it.
      const nextFiles = event.type === "node-created"
        ? applyFilesChanged(workspaceFiles, [event.path], [])
        : workspaceFiles;
      return { nodes: nextNodes, edges, workspaceFiles: nextFiles };
    }

    case "node-deleted": {
      let nextNodes = nodes;
      if (nodes.has(event.path)) {
        nextNodes = new Map(nodes);
        nextNodes.delete(event.path);
      }
      const kept = edges.filter((e) => e.source !== event.path && e.target !== event.path);
      return {
        nodes: nextNodes,
        edges: kept.length === edges.length ? edges : kept,
        workspaceFiles: applyFilesChanged(workspaceFiles, [], [event.path]),
      };
    }

    case "edge-created": {
      const key = edgeKey(event.edge);
      if (edges.some((e) => edgeKey(e) === key)) return state;
      return { nodes, edges: [...edges, event.edge], workspaceFiles };
    }

    case "edge-deleted": {
      const key = edgeKey(event.edge);
      const kept = edges.filter((e) => edgeKey(e) !== key);
      return { nodes, edges: kept.length === edges.length ? edges : kept, workspaceFiles };
    }

    case "topology-changed":
      return {
        nodes: applyNodeChanges(nodes, event.removed_nodes, event.added_nodes),
        edges: applyEdgeChanges(edges, event.removed_edges, event.added_edges),
        workspaceFiles: applyFilesChanged(
          workspaceFiles,
          event.added_nodes.filter((n) => n.note_type !== "folder").map((n) => n.path),
          event.removed_nodes,
        ),
      };

    case "files-changed":
      return {
        nodes,
        edges,
        workspaceFiles: applyFilesChanged(workspaceFiles, event.added_files, event.removed_files),
      };

    default:
      return state;
  }
}
