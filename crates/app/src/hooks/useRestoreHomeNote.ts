import { useEffect } from "react";
import { useGraphStore } from "../stores/graphStore";
import { useUIStore, loadHomeNoteForWorkspace } from "../stores/uiStore";
import { useWorkspaceStore } from "../stores/workspaceStore";

// Module-level flag — survives React StrictMode double-mount.
// The last workspace root whose home note was restored.
let lastRestoredRoot: string | null = null;

/**
 * Restores the workspace's saved home note ("Set as Home Note") when its graph
 * loads for the first time. Leaves the layout and the focus as they are.
 */
export function useRestoreHomeNote() {
  useEffect(() => {
    const root = useWorkspaceStore.getState().info?.root ?? null;
    const nodes = useGraphStore.getState().nodes;

    // Reset when workspace is closed so reopening restores it again
    if (!root) {
      lastRestoredRoot = null;
      return;
    }

    // Guard: only run once per workspace root
    if (nodes.size === 0 || root === lastRestoredRoot) return;
    lastRestoredRoot = root;

    const ui = useUIStore.getState();

    // If homeNotePath is already set (e.g. restored from segment cache), skip
    if (ui.homeNotePath) return;

    const persisted = loadHomeNoteForWorkspace(root);
    if (persisted && nodes.has(persisted)) ui.setHomeNote(persisted);
  }); // No deps — runs after every render, but module-level flag ensures body runs once per workspace
}
