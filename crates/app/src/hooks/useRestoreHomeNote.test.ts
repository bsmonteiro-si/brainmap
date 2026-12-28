import { beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { NodeDto } from "../api/types";
import { useGraphStore } from "../stores/graphStore";
import { useUIStore } from "../stores/uiStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { useRestoreHomeNote } from "./useRestoreHomeNote";

function node(path: string, note_type: string): [string, NodeDto] {
  return [path, { path, title: path, note_type, tags: [], modified: null, summary: null }];
}

function open(root: string, nodes: [string, NodeDto][]) {
  useWorkspaceStore.setState({ info: { name: "W", root, node_count: nodes.length, edge_count: 0, read_failures: [] } });
  useGraphStore.setState({ nodes: new Map(nodes) });
}

describe("useRestoreHomeNote", () => {
  beforeEach(() => {
    localStorage.clear();
    useUIStore.getState().resetWorkspaceState();
    useWorkspaceStore.setState({ info: null });
    renderHook(() => useRestoreHomeNote());
  });

  it("restores the home note the user chose, without changing the view", () => {
    const nodes = [node("a.md", "concept"), node("b.md", "summary")];
    open("/w", nodes);
    useUIStore.getState().setHomeNote("b.md");
    useUIStore.getState().resetWorkspaceState();

    renderHook(() => useRestoreHomeNote());

    expect(useUIStore.getState().homeNotePath).toBe("b.md");
    expect(useUIStore.getState().activeLeftTab).toBe("files");
    expect(useUIStore.getState().graphFocusPath).toBeNull();
  });

  it("chooses no home note by itself", () => {
    open("/other", [node("index.md", "index"), node("s.md", "summary")]);

    renderHook(() => useRestoreHomeNote());

    expect(useUIStore.getState().homeNotePath).toBeNull();
  });
});
