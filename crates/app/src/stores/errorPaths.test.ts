import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mocks ────────────────────────────────────────────────────────

const mockApi = {
  openWorkspace: vi.fn(),
  getStats: vi.fn(),
  readNote: vi.fn(),
  updateNote: vi.fn(),
  readPlainFile: vi.fn(),
  writePlainFile: vi.fn(),
  writeRawNote: vi.fn(),
  closeWorkspace: vi.fn(),
  switchWorkspace: vi.fn(),
  refreshWorkspace: vi.fn(),
  getTopology: vi.fn(),
};

vi.mock("../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

// Mock navigationStore
vi.mock("./navigationStore", () => ({
  useNavigationStore: {
    getState: () => ({
      push: vi.fn(),
      reset: vi.fn(),
    }),
  },
}));

// Mock tableFormatter
vi.mock("../components/Editor/tableFormatter", () => ({
  formatMarkdownTables: (s: string) => s,
}));

// Mock segmentStateCache
vi.mock("./segmentStateCache", () => ({
  cacheCurrentState: vi.fn(),
  restoreCachedState: vi.fn(),
  removeCachedState: vi.fn(),
  hasCachedState: vi.fn(() => false),
  clearAllCachedState: vi.fn(),
}));

// Mock segmentStore
vi.mock("./segmentStore", () => ({
  useSegmentStore: {
    getState: () => ({
      activeSegmentId: null,
      segments: [],
      setActiveSegmentId: vi.fn(),
      touchSegment: vi.fn(),
      addOpenSegment: vi.fn(),
      removeOpenSegment: vi.fn(),
      openSegmentIds: [],
    }),
  },
}));

// Mock undoStore
vi.mock("./undoStore", () => ({
  useUndoStore: {
    getState: () => ({
      clear: vi.fn(),
    }),
  },
}));

import { useWorkspaceStore } from "./workspaceStore";
import { useEditorStore } from "./editorStore";
import { useGraphStore } from "./graphStore";
import { useTabStore } from "./tabStore";

const sampleNote = {
  path: "Test/Note.md",
  title: "Test Note",
  note_type: "concept",
  tags: ["test"],
  status: "draft",
  created: "2026-01-01",
  modified: "2026-01-01",
  source: null,
  summary: null,
  links: [],
  extra: {},
  body: "# Test\nOriginal body",
};

// ── Setup ────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();

  // Reset workspaceStore
  useWorkspaceStore.setState({
    info: null,
    stats: null,
    isLoading: false,
    error: null,
    switchInProgress: false,
  });

  // Reset editorStore
  useEditorStore.getState().clear();

  // Reset graphStore
  useGraphStore.getState().reset();

  // Reset tabStore
  useTabStore.getState().reset();
});

// ── Tests ────────────────────────────────────────────────────────

describe("workspaceStore.openWorkspace handles API failure", () => {
  it("sets error state and clears isLoading on rejection", async () => {
    mockApi.openWorkspace.mockRejectedValue(new Error("connection refused"));

    await useWorkspaceStore.getState().openWorkspace("/bad/path");

    const s = useWorkspaceStore.getState();
    expect(s.isLoading).toBe(false);
    expect(s.error).toContain("connection refused");
    expect(s.info).toBeNull();
    expect(s.stats).toBeNull();
  });

  it("sets error when getStats fails after successful open", async () => {
    mockApi.openWorkspace.mockResolvedValue({
      name: "test", root: "/test", node_count: 5, edge_count: 3,
    });
    mockApi.getStats.mockRejectedValue(new Error("stats failed"));

    await useWorkspaceStore.getState().openWorkspace("/test");

    const s = useWorkspaceStore.getState();
    expect(s.isLoading).toBe(false);
    expect(s.error).toContain("stats failed");
    // info may or may not be set depending on implementation,
    // but isLoading must be false
  });
});

describe("editorStore.openNote handles API failure", () => {
  it("clears isLoading and keeps activeNote null on readNote failure", async () => {
    // readNote fails, and openPlainFile also fails
    mockApi.readNote.mockRejectedValue(new Error("file not found"));
    mockApi.readPlainFile.mockRejectedValue(new Error("also not found"));

    await useEditorStore.getState().openNote("nonexistent.md");

    const s = useEditorStore.getState();
    expect(s.isLoading).toBe(false);
    expect(s.activeNote).toBeNull();
  });
});

describe("editorStore.saveNote handles API failure", () => {
  it("preserves isDirty and clears savingInProgress on updateNote failure", async () => {
    mockApi.updateNote.mockRejectedValue(new Error("disk full"));

    useEditorStore.setState({
      activeNote: sampleNote,
      isDirty: true,
      editedBody: "unsaved changes",
      editedFrontmatter: { title: "Modified" },
    });

    await useEditorStore.getState().saveNote();

    const s = useEditorStore.getState();
    expect(s.isDirty).toBe(true);
    expect(s.savingInProgress).toBe(false);
    expect(s.editedBody).toBe("unsaved changes");
    expect(s.editedFrontmatter).toEqual({ title: "Modified" });
  });

  it("preserves isDirty on plain file save failure", async () => {
    mockApi.writePlainFile.mockRejectedValue(new Error("permission denied"));

    useEditorStore.setState({
      activeNote: null,
      activePlainFile: { path: "readme.txt", body: "original", binary: false },
      isDirty: true,
      editedBody: "new content",
    });

    await useEditorStore.getState().saveNote();

    const s = useEditorStore.getState();
    expect(s.isDirty).toBe(true);
    expect(s.savingInProgress).toBe(false);
  });

  it("preserves isDirty on raw note save failure", async () => {
    mockApi.writeRawNote.mockRejectedValue(new Error("parse error"));

    useEditorStore.setState({
      activeNote: sampleNote,
      isDirty: true,
      _rawDirty: true,
      rawContent: "invalid yaml",
      viewMode: "raw",
    });

    await useEditorStore.getState().saveNote();

    const s = useEditorStore.getState();
    expect(s.isDirty).toBe(true);
    expect(s._rawDirty).toBe(true);
    expect(s.savingInProgress).toBe(false);
  });
});

describe("store reset sequence", () => {
  it("closeWorkspace resets all stores to initial state", async () => {
    // Set up workspace with loaded state
    const wsInfo = { name: "test", root: "/test", node_count: 5, edge_count: 3 };
    const wsStats = { node_count: 5, edge_count: 3, nodes_by_type: {}, edges_by_rel: {}, edges_by_kind: {}, orphan_count: 0 };

    useWorkspaceStore.setState({
      info: wsInfo,
      stats: wsStats,
      isLoading: false,
      error: null,
    });

    // Set up editor state
    useEditorStore.setState({
      activeNote: sampleNote,
      isDirty: true,
      editedBody: "some edits",
      editedFrontmatter: { title: "Changed" },
      fmUndoStack: [null],
      fmRedoStack: [{ title: "prev" }],
      viewMode: "preview",
    });

    // Set up tab state
    useTabStore.getState().openTab("Test/Note.md", "note", "Test Note", "concept");
    useTabStore.getState().openTab("Other.md", "note", "Other", "reference");

    // Set up graph state
    useGraphStore.getState().applyEvent({
      type: "node-created",
      path: "Test/Note.md",
      node: { path: "Test/Note.md", title: "Test Note", note_type: "concept", tags: null, modified: null, summary: null },
    });

    // Verify stores have state
    expect(useWorkspaceStore.getState().info).not.toBeNull();
    expect(useEditorStore.getState().activeNote).not.toBeNull();
    expect(useTabStore.getState().tabs.length).toBeGreaterThan(0);
    expect(useGraphStore.getState().nodes.size).toBeGreaterThan(0);

    // Close workspace
    useWorkspaceStore.getState().closeWorkspace();

    // Verify all stores reset
    const ws = useWorkspaceStore.getState();
    expect(ws.info).toBeNull();
    expect(ws.stats).toBeNull();
    expect(ws.error).toBeNull();

    const ed = useEditorStore.getState();
    expect(ed.activeNote).toBeNull();
    expect(ed.isDirty).toBe(false);
    expect(ed.editedBody).toBeNull();
    expect(ed.editedFrontmatter).toBeNull();
    expect(ed.fmUndoStack).toEqual([]);
    expect(ed.fmRedoStack).toEqual([]);
    expect(ed.viewMode).toBe("edit");

    const tab = useTabStore.getState();
    expect(tab.tabs).toHaveLength(0);
    expect(tab.activeTabId).toBeNull();

    const graph = useGraphStore.getState();
    expect(graph.nodes.size).toBe(0);
    expect(graph.edges).toHaveLength(0);
  });
});
