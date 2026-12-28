import { describe, it, expect, beforeEach, vi } from "vitest";
import { useEditorStore } from "../stores/editorStore";
import { useTabStore } from "../stores/tabStore";
import { useGraphStore } from "../stores/graphStore";
import { useNavigationStore } from "../stores/navigationStore";
import { DEFAULT_TOAST_MS, toastLifetimeMs, useUndoStore } from "../stores/undoStore";
import { texBuildLabel, useTexBuildStore } from "../stores/texBuildStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { buildTexPdf } from "./texBuild";

// Real editorStore, tabStore, undoStore and texBuildStore with a mocked API
// bridge: the build action reads the editor buffer, saves it, shows that it is
// running, and reports the outcome through the toast.

const mockApi = {
  readNote: vi.fn(),
  updateNote: vi.fn(),
  readPlainFile: vi.fn(),
  writePlainFile: vi.fn(),
  buildTexPdf: vi.fn(),
  openInDefaultApp: vi.fn(),
};

vi.mock("../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("./logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

const TEX_PATH = "book/main.tex";
const WS_ROOT = "/ws";
const WS_INFO = { name: "ws", root: WS_ROOT, node_count: 0, edge_count: 0, read_failures: [] };
const BUILD_RESULT = {
  pdf_path: "book/main.pdf",
  pdf_absolute_path: "/ws/book/main.pdf",
  engine: "lualatex",
  duration_ms: 4230,
};

/** A promise the test settles by hand, to hold an API call in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function toast() {
  const state = useUndoStore.getState();
  return { message: state.toastMessage, lifetimeMs: toastLifetimeMs(state) };
}

function indicator() {
  return texBuildLabel(useTexBuildStore.getState().building);
}

/** Names of the API calls made so far, in order. */
function apiCallOrder(): string[] {
  return (["writePlainFile", "buildTexPdf", "openInDefaultApp"] as const)
    .flatMap((name) => mockApi[name].mock.invocationCallOrder.map((order) => ({ name, order })))
    .sort((a, b) => a.order - b.order)
    .map((call) => call.name);
}

beforeEach(() => {
  vi.clearAllMocks();
  useTabStore.getState().reset();
  useEditorStore.getState().clear();
  useNavigationStore.getState().reset();
  useGraphStore.getState().reset();
  useUndoStore.setState({ toastMessage: null, toastKey: 0, toastDuration: null });
  useTexBuildStore.setState({ building: [] });
  useWorkspaceStore.setState({ info: WS_INFO });
  mockApi.readPlainFile.mockImplementation(async (path: string) => ({ path, body: "old", binary: false }));
  mockApi.readNote.mockImplementation(async (path: string) => ({
    path, title: "Note", note_type: "reference", tags: [], status: null, created: "2026-12-01",
    modified: "2026-12-02", source: null, summary: null, links: [], extra: {}, body: "old",
  }));
  mockApi.writePlainFile.mockResolvedValue(undefined);
  mockApi.updateNote.mockResolvedValue(undefined);
  mockApi.buildTexPdf.mockResolvedValue(BUILD_RESULT);
  mockApi.openInDefaultApp.mockResolvedValue(undefined);
});

describe("buildTexPdf", () => {
  it("builds, opens the PDF in the default app, and reports the engine and time", async () => {
    await buildTexPdf(TEX_PATH);

    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
    expect(mockApi.openInDefaultApp).toHaveBeenCalledWith("/ws/book/main.pdf");
    expect(apiCallOrder()).toEqual(["buildTexPdf", "openInDefaultApp"]);
    expect(toast()).toEqual({
      message: "Built main.pdf with lualatex in 4.2 s",
      lifetimeMs: DEFAULT_TOAST_MS,
    });
  });

  it("shows the build as running until the backend answers", async () => {
    const build = deferred<typeof BUILD_RESULT>();
    mockApi.buildTexPdf.mockReturnValue(build.promise);

    const done = buildTexPdf(TEX_PATH);
    await vi.waitFor(() => expect(mockApi.buildTexPdf).toHaveBeenCalled());

    expect(indicator()).toBe("Building main.tex…");
    expect(mockApi.openInDefaultApp).not.toHaveBeenCalled();

    build.resolve(BUILD_RESULT);
    await done;

    expect(indicator()).toBeNull();
    expect(toast().message).toBe("Built main.pdf with lualatex in 4.2 s");
  });

  it("keeps showing the first build when a second request for it is turned away", async () => {
    const first = deferred<typeof BUILD_RESULT>();
    mockApi.buildTexPdf
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce("TEX_BUILD_IN_PROGRESS: a build of /ws/book/main.tex is already running");

    const firstDone = buildTexPdf(TEX_PATH);
    await vi.waitFor(() => expect(mockApi.buildTexPdf).toHaveBeenCalledTimes(1));
    await buildTexPdf(TEX_PATH);

    expect(toast().message).toBe("Already building main.tex");
    expect(indicator()).toBe("Building main.tex…");

    first.resolve(BUILD_RESULT);
    await firstDone;
    expect(indicator()).toBeNull();
  });

  it("keeps showing the build when the toast is cleared by a segment switch", async () => {
    const build = deferred<typeof BUILD_RESULT>();
    mockApi.buildTexPdf.mockReturnValue(build.promise);

    const done = buildTexPdf(TEX_PATH);
    await vi.waitFor(() => expect(mockApi.buildTexPdf).toHaveBeenCalled());
    useUndoStore.getState().clear();

    expect(indicator()).toBe("Building main.tex…");

    build.resolve(BUILD_RESULT);
    await done;
  });

  it("stops showing the build when it fails", async () => {
    mockApi.buildTexPdf.mockRejectedValue("TEX_BUILD_FAILED: main.tex:3: Undefined control sequence.");

    await buildTexPdf(TEX_PATH);

    expect(indicator()).toBeNull();
  });

  it("shows the TeX error without its code and does not open anything when the build fails", async () => {
    mockApi.buildTexPdf.mockRejectedValue(
      "TEX_BUILD_FAILED: main.tex:3: Undefined control sequence. (see main.log)",
    );

    await buildTexPdf(TEX_PATH);

    expect(toast()).toEqual({
      message: "Build failed: main.tex:3: Undefined control sequence. (see main.log)",
      lifetimeMs: 10_000,
    });
    expect(mockApi.openInDefaultApp).not.toHaveBeenCalled();
  });

  it("shows an untagged error whole", async () => {
    mockApi.buildTexPdf.mockRejectedValue("Not a .tex file: notes.txt");

    await buildTexPdf("notes.txt");

    expect(toast().message).toBe("Build failed: Not a .tex file: notes.txt");
  });

  it("reports a build that is already running as information, not as a failure", async () => {
    mockApi.buildTexPdf.mockRejectedValue(
      "TEX_BUILD_IN_PROGRESS: a build of /ws/book/main.tex is already running",
    );

    await buildTexPdf(TEX_PATH);

    expect(toast()).toEqual({ message: "Already building main.tex", lifetimeMs: DEFAULT_TOAST_MS });
    expect(mockApi.openInDefaultApp).not.toHaveBeenCalled();
  });

  it("says the PDF was built when only opening it fails", async () => {
    mockApi.openInDefaultApp.mockRejectedValue("Failed to open file: no application");

    await buildTexPdf(TEX_PATH);

    expect(toast()).toEqual({
      message: "Built main.pdf, but could not open it: Failed to open file: no application",
      lifetimeMs: 10_000,
    });
  });

  it("saves unsaved edits of the open .tex file before building", async () => {
    await useEditorStore.getState().openPlainFile(TEX_PATH);
    useEditorStore.getState().updateContent("\\documentclass{article} edited");

    await buildTexPdf(TEX_PATH);

    expect(mockApi.writePlainFile).toHaveBeenCalledWith(TEX_PATH, "\\documentclass{article} edited");
    expect(apiCallOrder()).toEqual(["writePlainFile", "buildTexPdf", "openInDefaultApp"]);
    expect(useEditorStore.getState().isDirty).toBe(false);
  });

  it("saves an unsaved bibliography that is open while another file is built", async () => {
    await useEditorStore.getState().openPlainFile("book/refs.bib");
    useEditorStore.getState().updateContent("@book{a}");

    await buildTexPdf(TEX_PATH);

    expect(mockApi.writePlainFile).toHaveBeenCalledWith("book/refs.bib", "@book{a}");
    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
  });

  it("does not save an unsaved file that is not a LaTeX source", async () => {
    await useEditorStore.getState().openPlainFile("scratch.txt");
    useEditorStore.getState().updateContent("draft");

    await buildTexPdf(TEX_PATH);

    expect(mockApi.writePlainFile).not.toHaveBeenCalled();
    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
    expect(useEditorStore.getState().isDirty).toBe(true);
  });

  it("does not save an unsaved note", async () => {
    await useEditorStore.getState().openNote("Chapter.md");
    useEditorStore.getState().updateContent("draft");

    await buildTexPdf(TEX_PATH);

    expect(mockApi.updateNote).not.toHaveBeenCalled();
    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
  });

  it("builds when the save went through and the user typed again meanwhile", async () => {
    await useEditorStore.getState().openPlainFile(TEX_PATH);
    useEditorStore.getState().updateContent("first edit");
    const write = deferred<void>();
    mockApi.writePlainFile.mockReturnValue(write.promise);

    const done = buildTexPdf(TEX_PATH);
    await vi.waitFor(() => expect(mockApi.writePlainFile).toHaveBeenCalled());
    useEditorStore.getState().updateContent("second edit");
    write.resolve();
    await done;

    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
    expect(useEditorStore.getState().isDirty).toBe(true);
    expect(toast().message).toBe("Built main.pdf with lualatex in 4.2 s");
  });

  it("builds in the workspace the request came from when the active one changes during the save", async () => {
    await useEditorStore.getState().openPlainFile(TEX_PATH);
    useEditorStore.getState().updateContent("edited");
    const write = deferred<void>();
    mockApi.writePlainFile.mockReturnValue(write.promise);

    const done = buildTexPdf(TEX_PATH);
    await vi.waitFor(() => expect(mockApi.writePlainFile).toHaveBeenCalled());
    useWorkspaceStore.setState({ info: { ...WS_INFO, root: "/other" } });
    write.resolve();
    await done;

    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
  });

  it("leaves a .tex plain file alone while a note owns the buffer", async () => {
    await useEditorStore.getState().openNote("Chapter.md");
    useEditorStore.getState().updateContent("draft");
    // Both owner fields set: `activeNote` wins, so `saveNote` would write the note.
    useEditorStore.setState({ activePlainFile: { path: TEX_PATH, body: "old", binary: false } });

    await buildTexPdf(TEX_PATH);

    expect(mockApi.updateNote).not.toHaveBeenCalled();
    expect(mockApi.writePlainFile).not.toHaveBeenCalled();
    expect(mockApi.buildTexPdf).toHaveBeenCalledWith(TEX_PATH, WS_ROOT);
  });

  it("clips a very long failure message", async () => {
    mockApi.buildTexPdf.mockRejectedValue(`TEX_NOT_ROOT: ${"x".repeat(2000)}`);

    await buildTexPdf(TEX_PATH);

    expect(toast().message!.length).toBeLessThanOrEqual("Build failed: ".length + 401);
    expect(toast().message!.endsWith("…")).toBe(true);
  });

  it("reports a failure it did not expect as a toast and does not reject", async () => {
    await useEditorStore.getState().openPlainFile(TEX_PATH);
    useEditorStore.getState().updateContent("edited");
    const realSaveNote = useEditorStore.getState().saveNote;
    useEditorStore.setState({ saveNote: () => Promise.reject(new Error("store broke")) });

    try {
      await expect(buildTexPdf(TEX_PATH)).resolves.toBeUndefined();
    } finally {
      useEditorStore.setState({ saveNote: realSaveNote });
    }

    expect(toast()).toEqual({ message: "Build failed: store broke", lifetimeMs: 10_000 });
    expect(mockApi.buildTexPdf).not.toHaveBeenCalled();
    expect(indicator()).toBeNull();
  });

  it("cancels the build when the open .tex file cannot be saved", async () => {
    await useEditorStore.getState().openPlainFile(TEX_PATH);
    useEditorStore.getState().updateContent("edited");
    mockApi.writePlainFile.mockRejectedValue(new Error("disk full"));

    await buildTexPdf(TEX_PATH);

    expect(mockApi.buildTexPdf).not.toHaveBeenCalled();
    expect(toast()).toEqual({
      message: "Build cancelled: could not save main.tex",
      lifetimeMs: 10_000,
    });
    expect(indicator()).toBeNull();
  });
});
