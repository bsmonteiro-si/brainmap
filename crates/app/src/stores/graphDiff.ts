/**
 * Pure function for applying topology diff events to graph state.
 *
 * Used by both graphStore.applyEvent (for live updates) and
 * segmentStateCache.applyEventToSnapshot (for background segments).
 */

import type { NodeDto, EdgeDto, WorkspaceEvent } from "../api/types";

interface GraphData {
  nodes: Map<string, NodeDto>;
  edges: EdgeDto[];
  workspaceFiles: string[];
}

/**
 * Apply a `files-changed` event to the workspace file list.
 *
 * Returns the SAME array when nothing is added or removed. The watcher reports
 * every modified file in `added`, so most events change nothing, and a new
 * array identity makes every subscriber rebuild (the file tree walks the whole
 * list). Callers rely on the identity to skip that work.
 */
export function applyFilesChanged(files: string[], added: string[], removed: string[]): string[] {
  const existing = new Set(files);
  const removedSet = new Set<string>();
  for (const f of removed) {
    if (existing.has(f)) removedSet.add(f);
  }
  const toAdd: string[] = [];
  const addSeen = new Set<string>();
  for (const f of added) {
    if (addSeen.has(f)) continue;
    addSeen.add(f);
    if (!existing.has(f) || removedSet.has(f)) toAdd.push(f);
  }
  if (removedSet.size === 0 && toAdd.length === 0) return files;

  const next = removedSet.size === 0 ? [...files] : files.filter((f) => !removedSet.has(f));
  for (const f of toAdd) next.push(f);
  return next;
}

/**
 * Apply a workspace event to graph data, returning the updated data.
 * Mutates and returns the same Maps/arrays for efficiency.
 */
export function applyTopologyDiff(state: GraphData, event: WorkspaceEvent): GraphData {
  const { nodes, edges, workspaceFiles } = state;

  switch (event.type) {
    case "node-created": {
      nodes.set(event.path, event.node);
      if (!workspaceFiles.includes(event.path)) {
        workspaceFiles.push(event.path);
      }
      return { nodes, edges, workspaceFiles };
    }

    case "node-updated": {
      nodes.set(event.path, event.node);
      return { nodes, edges, workspaceFiles };
    }

    case "node-deleted": {
      nodes.delete(event.path);
      const newEdges = edges.filter(
        (e) => e.source !== event.path && e.target !== event.path,
      );
      const newFiles = workspaceFiles.filter((f) => f !== event.path);
      return { nodes, edges: newEdges, workspaceFiles: newFiles };
    }

    case "edge-created": {
      edges.push(event.edge);
      return { nodes, edges, workspaceFiles };
    }

    case "edge-deleted": {
      const filtered = edges.filter(
        (e) =>
          !(
            e.source === event.edge.source &&
            e.target === event.edge.target &&
            e.rel === event.edge.rel
          ),
      );
      return { nodes, edges: filtered, workspaceFiles };
    }

    case "topology-changed": {
      for (const path of event.removed_nodes) {
        nodes.delete(path);
      }
      for (const n of event.added_nodes) {
        nodes.set(n.path, n);
      }

      const removedKeys = new Set(
        event.removed_edges.map((e) => `${e.source}|${e.target}|${e.rel}`),
      );
      let newEdges = edges.filter(
        (e) => !removedKeys.has(`${e.source}|${e.target}|${e.rel}`),
      );
      newEdges = [...newEdges, ...event.added_edges];

      // Deduplicate edges (safety net for double-emit from command + watcher)
      const edgeKeys = new Set<string>();
      newEdges = newEdges.filter((e) => {
        const key = `${e.source}|${e.target}|${e.rel}`;
        if (edgeKeys.has(key)) return false;
        edgeKeys.add(key);
        return true;
      });

      // Update workspaceFiles: remove deleted non-folder nodes, add new non-folder nodes
      const removedSet = new Set(event.removed_nodes);
      let newFiles = workspaceFiles.filter((f) => !removedSet.has(f));
      for (const n of event.added_nodes) {
        if (n.note_type !== "folder" && !newFiles.includes(n.path)) {
          newFiles.push(n.path);
        }
      }

      return { nodes, edges: newEdges, workspaceFiles: newFiles };
    }

    case "files-changed": {
      return {
        nodes,
        edges,
        workspaceFiles: applyFilesChanged(workspaceFiles, event.added_files, event.removed_files),
      };
    }

    default:
      return { nodes, edges, workspaceFiles };
  }
}
