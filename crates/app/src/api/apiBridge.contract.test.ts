import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Mocks (must be before TauriBridge import) ---

const mockInvoke = vi.fn().mockResolvedValue(null);
const mockListen = vi.fn().mockResolvedValue(() => {});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

vi.mock("../utils/logger", () => ({
  log: { info: vi.fn(), error: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

import { TauriBridge } from "./tauri";

describe("TauriBridge contract tests", () => {
  let bridge: TauriBridge;

  beforeEach(() => {
    mockInvoke.mockReset();
    mockInvoke.mockResolvedValue(null);
    bridge = new TauriBridge();
  });

  // ── Workspace ──────────────────────────────────────────────────────

  describe("workspace commands", () => {
    it("openWorkspace maps to open_workspace with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ name: "ws", root: "/tmp", node_count: 0, edge_count: 0, read_failures: [] });
      await bridge.openWorkspace("/tmp/ws");
      expect(mockInvoke).toHaveBeenCalledWith("open_workspace", { path: "/tmp/ws", create: false });
    });

    it("openWorkspace passes create on", async () => {
      mockInvoke.mockResolvedValueOnce({ name: "ws", root: "/tmp", node_count: 0, edge_count: 0, read_failures: [] });
      await bridge.openWorkspace("/tmp/ws", { create: true });
      expect(mockInvoke).toHaveBeenCalledWith("open_workspace", { path: "/tmp/ws", create: true });
    });

    it("switchWorkspace maps to switch_workspace with root param", async () => {
      mockInvoke.mockResolvedValueOnce({ name: "ws", root: "/tmp", node_count: 0, edge_count: 0, read_failures: [] });
      await bridge.switchWorkspace("/tmp/ws");
      expect(mockInvoke).toHaveBeenCalledWith("switch_workspace", { root: "/tmp/ws" });
    });

    it("closeWorkspace maps to close_workspace with root param", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.closeWorkspace("/tmp/ws");
      expect(mockInvoke).toHaveBeenCalledWith("close_workspace", { root: "/tmp/ws" });
    });

    it("retryReadFailures maps to retry_read_failures and returns the failures left", async () => {
      const read_failures = [{ path: "a.md", error: "Operation timed out", stale: true }];
      mockInvoke.mockResolvedValueOnce({ name: "ws", root: "/tmp", node_count: 0, edge_count: 0, read_failures });
      const info = await bridge.retryReadFailures();
      expect(mockInvoke).toHaveBeenCalledWith("retry_read_failures");
      expect(info.read_failures).toEqual(read_failures);
    });

    it("refreshWorkspace maps to refresh_workspace with no params", async () => {
      mockInvoke.mockResolvedValueOnce({ name: "ws", root: "/tmp", node_count: 0, edge_count: 0, read_failures: [] });
      await bridge.refreshWorkspace();
      expect(mockInvoke).toHaveBeenCalledWith("refresh_workspace");
    });
  });

  // ── Graph / Topology ───────────────────────────────────────────────

  describe("graph commands", () => {
    it("getGraphTopology maps to get_graph_topology with no params", async () => {
      mockInvoke.mockResolvedValueOnce({ nodes: [], edges: [] });
      await bridge.getGraphTopology();
      expect(mockInvoke).toHaveBeenCalledWith("get_graph_topology");
    });

    it("getNodeSummary maps to get_node_summary with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ path: "a.md", title: "A" });
      await bridge.getNodeSummary("notes/a.md");
      expect(mockInvoke).toHaveBeenCalledWith("get_node_summary", { path: "notes/a.md" });
    });

    it("getStats maps to get_stats with no params", async () => {
      mockInvoke.mockResolvedValueOnce({ node_count: 0, edge_count: 0 });
      await bridge.getStats();
      expect(mockInvoke).toHaveBeenCalledWith("get_stats");
    });

    it("getNeighbors maps to get_neighbors with params object", async () => {
      mockInvoke.mockResolvedValueOnce({ nodes: [], edges: [] });
      await bridge.getNeighbors("a.md", 2, "Outgoing", "related_to");
      expect(mockInvoke).toHaveBeenCalledWith("get_neighbors", {
        params: { path: "a.md", depth: 2, direction: "Outgoing", rel_filter: "related_to" },
      });
    });

    it("getNeighbors passes undefined for optional params when omitted", async () => {
      mockInvoke.mockResolvedValueOnce({ nodes: [], edges: [] });
      await bridge.getNeighbors("a.md", 1);
      expect(mockInvoke).toHaveBeenCalledWith("get_neighbors", {
        params: { path: "a.md", depth: 1, direction: undefined, rel_filter: undefined },
      });
    });
  });

  // ── Notes CRUD ─────────────────────────────────────────────────────

  describe("note commands", () => {
    it("readNote maps to get_node_content with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ path: "a.md", title: "A", body: "" });
      await bridge.readNote("notes/a.md");
      expect(mockInvoke).toHaveBeenCalledWith("get_node_content", { path: "notes/a.md" });
    });

    it("listNodes maps to list_nodes with params object (empty when no filters)", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.listNodes();
      expect(mockInvoke).toHaveBeenCalledWith("list_nodes", { params: {} });
    });

    it("listNodes maps to list_nodes with filter params", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.listNodes({ note_type: "concept", tag: "ai", status: "active" });
      expect(mockInvoke).toHaveBeenCalledWith("list_nodes", {
        params: { note_type: "concept", tag: "ai", status: "active" },
      });
    });

    it("createNote maps to create_node with params object", async () => {
      mockInvoke.mockResolvedValueOnce("notes/test.md");
      await bridge.createNote({ path: "test.md", title: "Test", note_type: "concept" });
      expect(mockInvoke).toHaveBeenCalledWith("create_node", {
        params: { path: "test.md", title: "Test", note_type: "concept" },
      });
    });

    it("createNote passes optional fields in params", async () => {
      mockInvoke.mockResolvedValueOnce("test.md");
      await bridge.createNote({
        path: "test.md",
        title: "Test",
        note_type: "concept",
        tags: ["a", "b"],
        status: "active",
        source: "http://example.com",
        summary: "A summary",
        extra: { key: "val" },
        body: "# Content",
      });
      expect(mockInvoke).toHaveBeenCalledWith("create_node", {
        params: {
          path: "test.md",
          title: "Test",
          note_type: "concept",
          tags: ["a", "b"],
          status: "active",
          source: "http://example.com",
          summary: "A summary",
          extra: { key: "val" },
          body: "# Content",
        },
      });
    });

    it("updateNote maps to update_node with params object", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.updateNote({ path: "test.md", title: "Updated" });
      expect(mockInvoke).toHaveBeenCalledWith("update_node", {
        params: { path: "test.md", title: "Updated" },
      });
    });

    it("deleteNote maps to delete_node with path and force params", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.deleteNote("test.md", true);
      expect(mockInvoke).toHaveBeenCalledWith("delete_node", { path: "test.md", force: true });
    });

    it("deleteNote defaults force to false when omitted", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.deleteNote("test.md");
      expect(mockInvoke).toHaveBeenCalledWith("delete_node", { path: "test.md", force: false });
    });

    it("duplicateNote maps to duplicate_note with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ path: "test (copy).md", title: "Test" });
      await bridge.duplicateNote("test.md");
      expect(mockInvoke).toHaveBeenCalledWith("duplicate_note", { path: "test.md" });
    });

    it("writeRawNote maps to write_raw_note with path and content params", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.writeRawNote("test.md", "---\ntitle: T\n---\nbody");
      expect(mockInvoke).toHaveBeenCalledWith("write_raw_note", {
        path: "test.md",
        content: "---\ntitle: T\n---\nbody",
      });
    });

    it("convertToNote maps to convert_to_note with path and note_type params", async () => {
      mockInvoke.mockResolvedValueOnce("notes/test.md");
      await bridge.convertToNote("test.txt", "concept");
      expect(mockInvoke).toHaveBeenCalledWith("convert_to_note", {
        path: "test.txt",
        note_type: "concept",
      });
    });

    it("convertToNote passes undefined note_type when omitted", async () => {
      mockInvoke.mockResolvedValueOnce("notes/test.md");
      await bridge.convertToNote("test.txt");
      expect(mockInvoke).toHaveBeenCalledWith("convert_to_note", {
        path: "test.txt",
        note_type: undefined,
      });
    });
  });

  // ── Links ──────────────────────────────────────────────────────────

  describe("link commands", () => {
    it("createLink maps to create_link with params object", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.createLink("a.md", "b.md", "related_to", "see also");
      expect(mockInvoke).toHaveBeenCalledWith("create_link", {
        params: { source: "a.md", target: "b.md", rel: "related_to", annotation: "see also" },
      });
    });

    it("createLink passes undefined annotation when omitted", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.createLink("a.md", "b.md", "related_to");
      expect(mockInvoke).toHaveBeenCalledWith("create_link", {
        params: { source: "a.md", target: "b.md", rel: "related_to", annotation: undefined },
      });
    });

    it("deleteLink maps to delete_link with flat source/target/rel params", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.deleteLink("a.md", "b.md", "related_to");
      expect(mockInvoke).toHaveBeenCalledWith("delete_link", {
        source: "a.md",
        target: "b.md",
        rel: "related_to",
      });
    });

    it("listLinks maps to list_links with params object", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.listLinks("a.md", "Both", "related_to");
      expect(mockInvoke).toHaveBeenCalledWith("list_links", {
        params: { path: "a.md", direction: "Both", rel_filter: "related_to" },
      });
    });

    it("listLinks passes undefined rel_filter when omitted", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.listLinks("a.md", "Outgoing");
      expect(mockInvoke).toHaveBeenCalledWith("list_links", {
        params: { path: "a.md", direction: "Outgoing", rel_filter: undefined },
      });
    });
  });

  // ── Search ─────────────────────────────────────────────────────────

  describe("search commands", () => {
    it("search maps to search_notes with params object", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.search("hello", { note_type: "concept", tag: "ai", status: "active" });
      expect(mockInvoke).toHaveBeenCalledWith("search_notes", {
        params: { query: "hello", note_type: "concept", tag: "ai", status: "active" },
      });
    });

    it("search passes undefined filters when omitted", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.search("hello");
      expect(mockInvoke).toHaveBeenCalledWith("search_notes", {
        params: { query: "hello", note_type: undefined, tag: undefined, status: undefined },
      });
    });
  });

  // ── Folders ────────────────────────────────────────────────────────

  describe("folder commands", () => {
    it("createFolder maps to create_folder with path param", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.createFolder("notes/subfolder");
      expect(mockInvoke).toHaveBeenCalledWith("create_folder", { path: "notes/subfolder" });
    });

    it("deleteFolder maps to delete_folder with path and force params", async () => {
      mockInvoke.mockResolvedValueOnce({ deleted_paths: ["a.md"] });
      await bridge.deleteFolder("notes/old", true);
      expect(mockInvoke).toHaveBeenCalledWith("delete_folder", {
        path: "notes/old",
        force: true,
      });
    });

    it("deleteFolder defaults force to false when omitted", async () => {
      mockInvoke.mockResolvedValueOnce({ deleted_paths: [] });
      await bridge.deleteFolder("notes/old");
      expect(mockInvoke).toHaveBeenCalledWith("delete_folder", {
        path: "notes/old",
        force: false,
      });
    });
  });

  // ── Plain files ────────────────────────────────────────────────────

  describe("plain file commands", () => {
    it("listWorkspaceFiles maps to list_workspace_files with no params", async () => {
      mockInvoke.mockResolvedValueOnce(["a.md", "b.canvas"]);
      await bridge.listWorkspaceFiles();
      expect(mockInvoke).toHaveBeenCalledWith("list_workspace_files");
    });

    it("listWorkspaceSymlinks maps to list_workspace_symlinks with no params", async () => {
      mockInvoke.mockResolvedValueOnce(["External-Linked"]);
      const result = await bridge.listWorkspaceSymlinks();
      expect(mockInvoke).toHaveBeenCalledWith("list_workspace_symlinks");
      expect(result).toEqual(["External-Linked"]);
    });

    it("createPlainFile maps to create_plain_file with path and body params", async () => {
      mockInvoke.mockResolvedValueOnce("test.txt");
      await bridge.createPlainFile("test.txt", "content");
      expect(mockInvoke).toHaveBeenCalledWith("create_plain_file", {
        path: "test.txt",
        body: "content",
      });
    });

    it("createPlainFile passes undefined body when omitted", async () => {
      mockInvoke.mockResolvedValueOnce("test.txt");
      await bridge.createPlainFile("test.txt");
      expect(mockInvoke).toHaveBeenCalledWith("create_plain_file", {
        path: "test.txt",
        body: undefined,
      });
    });

    it("readPlainFile maps to read_plain_file with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ path: "test.txt", body: "content" });
      await bridge.readPlainFile("test.txt");
      expect(mockInvoke).toHaveBeenCalledWith("read_plain_file", { path: "test.txt" });
    });

    it("readCsvFile maps to read_csv_file with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ path: "data.csv", body: "a,b\n1,2\n", binary: false });
      await bridge.readCsvFile("data.csv");
      expect(mockInvoke).toHaveBeenCalledWith("read_csv_file", { path: "data.csv" });
    });

    it("deletePlainFile maps to delete_plain_file with path param", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.deletePlainFile("test.txt");
      expect(mockInvoke).toHaveBeenCalledWith("delete_plain_file", { path: "test.txt" });
    });

    it("writePlainFile maps to write_plain_file with path and body params", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.writePlainFile("test.txt", "new content");
      expect(mockInvoke).toHaveBeenCalledWith("write_plain_file", {
        path: "test.txt",
        body: "new content",
      });
    });
  });

  // ── Move operations ────────────────────────────────────────────────

  describe("move commands", () => {
    it("moveNote maps to move_note with camelCase oldPath/newPath params", async () => {
      mockInvoke.mockResolvedValueOnce({ new_path: "b.md", rewritten_paths: [] });
      await bridge.moveNote("a.md", "b.md");
      // TauriBridge sends camelCase; Tauri v2 auto-converts to snake_case on Rust side
      expect(mockInvoke).toHaveBeenCalledWith("move_note", { oldPath: "a.md", newPath: "b.md" });
    });

    it("movePlainFile maps to move_plain_file with camelCase oldPath/newPath params", async () => {
      mockInvoke.mockResolvedValueOnce("b.txt");
      await bridge.movePlainFile("a.txt", "b.txt");
      expect(mockInvoke).toHaveBeenCalledWith("move_plain_file", {
        oldPath: "a.txt",
        newPath: "b.txt",
      });
    });

    it("moveFolder maps to move_folder with camelCase oldFolder/newFolder params", async () => {
      mockInvoke.mockResolvedValueOnce({ new_folder: "dir2", moved_notes: [], rewritten_paths: [] });
      await bridge.moveFolder("dir1", "dir2");
      expect(mockInvoke).toHaveBeenCalledWith("move_folder", {
        oldFolder: "dir1",
        newFolder: "dir2",
      });
    });
  });

  // ── Resolve / PDF ──────────────────────────────────────────────────

  describe("resolve and PDF commands", () => {
    it("resolveImagePath maps to resolve_image_path with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ absolute_path: "/tmp/img.png" });
      await bridge.resolveImagePath("img.png");
      expect(mockInvoke).toHaveBeenCalledWith("resolve_image_path", { path: "img.png" });
    });

    it("resolveVideoPath maps to resolve_video_path with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ absolute_path: "/tmp/vid.mp4" });
      await bridge.resolveVideoPath("vid.mp4");
      expect(mockInvoke).toHaveBeenCalledWith("resolve_video_path", { path: "vid.mp4" });
    });

    it("resolvePdfPath maps to resolve_pdf_path with path param", async () => {
      mockInvoke.mockResolvedValueOnce({ absolute_path: "/tmp/doc.pdf" });
      await bridge.resolvePdfPath("doc.pdf");
      expect(mockInvoke).toHaveBeenCalledWith("resolve_pdf_path", { path: "doc.pdf" });
    });

    it("loadPdfHighlights maps to load_pdf_highlights with camelCase pdfPath param", async () => {
      mockInvoke.mockResolvedValueOnce([]);
      await bridge.loadPdfHighlights("doc.pdf");
      // TauriBridge sends camelCase pdfPath; Tauri v2 converts to pdf_path
      expect(mockInvoke).toHaveBeenCalledWith("load_pdf_highlights", { pdfPath: "doc.pdf" });
    });

    it("savePdfHighlights maps to save_pdf_highlights with camelCase pdfPath and highlights", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      const highlights = [{ id: "h1", page: 1, rects: [], text: "hi", color: "#ff0" }];
      await bridge.savePdfHighlights("doc.pdf", highlights as any);
      expect(mockInvoke).toHaveBeenCalledWith("save_pdf_highlights", {
        pdfPath: "doc.pdf",
        highlights,
      });
    });
  });

  // ── OS integration ─────────────────────────────────────────────────

  describe("OS integration commands", () => {
    it("revealInFileManager maps to reveal_in_file_manager with path param", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.revealInFileManager("/absolute/path/to/file.md");
      expect(mockInvoke).toHaveBeenCalledWith("reveal_in_file_manager", {
        path: "/absolute/path/to/file.md",
      });
    });

    it("openInDefaultApp maps to open_in_default_app with path param", async () => {
      mockInvoke.mockResolvedValueOnce(undefined);
      await bridge.openInDefaultApp("/absolute/path/to/file.pdf");
      expect(mockInvoke).toHaveBeenCalledWith("open_in_default_app", {
        path: "/absolute/path/to/file.pdf",
      });
    });

    it("buildTexPdf sends the workspace root when given one", async () => {
      await bridge.buildTexPdf("book/main.tex", "/ws");
      expect(mockInvoke).toHaveBeenCalledWith("build_tex_pdf", { path: "book/main.tex", root: "/ws" });
    });

    it("buildTexPdf maps to build_tex_pdf with path param and returns the result", async () => {
      const result = {
        pdf_path: "book/main.pdf",
        pdf_absolute_path: "/ws/book/main.pdf",
        engine: "lualatex",
        duration_ms: 4200,
      };
      mockInvoke.mockResolvedValueOnce(result);
      await expect(bridge.buildTexPdf("book/main.tex")).resolves.toEqual(result);
      expect(mockInvoke).toHaveBeenCalledWith("build_tex_pdf", { path: "book/main.tex", root: null });
    });
  });

  // ── Import ─────────────────────────────────────────────────────────

  describe("import commands", () => {
    it("importFiles maps to import_files with camelCase sourcePaths and targetDir params", async () => {
      mockInvoke.mockResolvedValueOnce({ imported: [], errors: [] });
      await bridge.importFiles(["/tmp/a.png", "/tmp/b.pdf"], "assets");
      expect(mockInvoke).toHaveBeenCalledWith("import_files", {
        sourcePaths: ["/tmp/a.png", "/tmp/b.pdf"],
        targetDir: "assets",
      });
    });
  });

  // ── Event listener ─────────────────────────────────────────────────

  describe("event listener", () => {
    it("onEvent listens on brainmap://workspace-event channel", () => {
      bridge.onEvent(() => {});
      expect(mockListen).toHaveBeenCalledWith(
        "brainmap://workspace-event",
        expect.any(Function),
      );
    });

    it("onEvent returns an unsubscribe function", () => {
      const unsub = bridge.onEvent(() => {});
      expect(typeof unsub).toBe("function");
    });
  });
});
