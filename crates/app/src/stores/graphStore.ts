import { create } from "zustand";
import type { EdgeDto, NodeDto, WorkspaceEvent } from "../api/types";
import { getAPI } from "../api/bridge";
import { applyTopologyDiff } from "./graphDiff";
import { log } from "../utils/logger";

interface GraphState {
  nodes: Map<string, NodeDto>;
  edges: EdgeDto[];
  workspaceFiles: string[];
  /// Workspace-relative paths of symlinked directories. Refreshed only on full
  /// topology reload — runtime-created symlinks won't appear here until reload.
  workspaceSymlinks: Set<string>;
  /// Incremented by every event that names a node, even when `nodes` keeps
  /// its identity because the node did not change. Caches of node data that
  /// `NodeDto` does not carry (status in tooltip summaries) clear on it.
  nodeRevision: number;
  selectedNodePath: string | null;
  expandedNodes: Set<string>;
  isLoading: boolean;

  loadTopology: () => Promise<void>;
  selectNode: (path: string | null) => void;
  expandNode: (path: string) => Promise<void>;
  applyEvent: (event: WorkspaceEvent) => void;
  reset: () => void;
}

function eventNamesNode(event: WorkspaceEvent): boolean {
  switch (event.type) {
    case "node-created":
    case "node-updated":
    case "node-deleted":
      return true;
    case "topology-changed":
      return event.added_nodes.length > 0 || event.removed_nodes.length > 0;
    default:
      return false;
  }
}

export const useGraphStore = create<GraphState>((set, get) => ({
  nodes: new Map(),
  edges: [],
  workspaceFiles: [],
  workspaceSymlinks: new Set(),
  nodeRevision: 0,
  selectedNodePath: null,
  expandedNodes: new Set(),
  isLoading: false,

  loadTopology: async () => {
    set({ isLoading: true });
    try {
      const api = await getAPI();
      log.info("stores::graph", "loading topology");
      const [topology, workspaceFiles, workspaceSymlinks] = await Promise.all([
        api.getGraphTopology(),
        api.listWorkspaceFiles(),
        api.listWorkspaceSymlinks(),
      ]);
      log.info("stores::graph", "topology loaded", { nodes: topology.nodes.length, edges: topology.edges.length, files: workspaceFiles.length, symlinks: workspaceSymlinks.length });
      const nodes = new Map<string, NodeDto>();
      for (const n of topology.nodes) {
        nodes.set(n.path, n);
      }
      set({ nodes, edges: topology.edges, workspaceFiles, workspaceSymlinks: new Set(workspaceSymlinks), isLoading: false });
    } catch (e) {
      log.error("stores::graph", "failed to load topology", { error: String(e) });
      set({ isLoading: false });
    }
  },

  selectNode: (path: string | null) => {
    set({ selectedNodePath: path });
  },

  expandNode: async (path: string) => {
    const { expandedNodes, nodes, edges } = get();
    if (expandedNodes.has(path)) return;

    try {
      const api = await getAPI();
      const subgraph = await api.getNeighbors(path, 1);

      const newNodes = new Map(nodes);
      for (const n of subgraph.nodes) {
        if (!newNodes.has(n.path)) {
          newNodes.set(n.path, n);
        }
      }

      const existingEdgeKeys = new Set(
        edges.map((e) => `${e.source}|${e.target}|${e.rel}`)
      );
      const newEdges = [...edges];
      for (const e of subgraph.edges) {
        const key = `${e.source}|${e.target}|${e.rel}`;
        if (!existingEdgeKeys.has(key)) {
          newEdges.push(e);
        }
      }

      const newExpanded = new Set(expandedNodes);
      newExpanded.add(path);

      set({ nodes: newNodes, edges: newEdges, expandedNodes: newExpanded });
    } catch (e) {
      log.error("stores::graph", "failed to expand node", { path, error: String(e) });
    }
  },

  reset: () => set({
    nodes: new Map(),
    edges: [],
    workspaceFiles: [],
    workspaceSymlinks: new Set(),
    nodeRevision: 0,
    selectedNodePath: null,
    expandedNodes: new Set(),
    isLoading: false,
  }),

  applyEvent: (event: WorkspaceEvent) => {
    // Set only the fields whose identity changed: applyTopologyDiff keeps the
    // input reference when content is equal, and every new identity makes the
    // file tree, the graph view and the dialogs recompute over the whole list.
    const { nodes, edges, workspaceFiles, nodeRevision } = get();
    const result = applyTopologyDiff({ nodes, edges, workspaceFiles }, event);
    const patch: Partial<GraphState> = {};
    if (result.nodes !== nodes) patch.nodes = result.nodes;
    if (result.edges !== edges) patch.edges = result.edges;
    if (result.workspaceFiles !== workspaceFiles) patch.workspaceFiles = result.workspaceFiles;
    if (eventNamesNode(event)) patch.nodeRevision = nodeRevision + 1;
    if (Object.keys(patch).length > 0) set(patch);
  },
}));
