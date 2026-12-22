import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useEditorStore, invalidatePendingEditorLoads, registerEditorViewport } from "./editorStore";
import { useTabStore } from "./tabStore";
import { useGraphStore } from "./graphStore";
import { useNavigationStore } from "./navigationStore";
import { useUndoStore } from "./undoStore";
import { closeTabAndNavigateNext, closeAllTabsWithSave, closeTabsToRightWithSave } from "./tabActions";
import { useAutoSave } from "../hooks/useAutoSave";

// Real editorStore, tabStore and graphStore with a mocked API bridge: these
// tests cover the coordination between the stores when a tab is closed, which
// the per-store tests cannot see because they mock the other store.

const mockApi = {
  readNote: vi.fn(),
  updateNote: vi.fn(),
  readPlainFile: vi.fn(),
  writePlainFile: vi.fn(),
  writeRawNote: vi.fn(),
  moveFolder: vi.fn(),
  getGraphTopology: vi.fn(),
  listWorkspaceFiles: vi.fn(),
  listWorkspaceSymlinks: vi.fn(),
};

/** A promise the test settles by hand, to hold an API call in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

vi.mock("../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

const NOTE_PATH = "Chapter II.md";
const NOTE_BODY = "# Chapter II\n\nStudy notes that must survive.";
const OTHER_NOTE_PATH = "Chapter I.md";
const OTHER_NOTE_BODY = "# Chapter I\n\nAnother note.";
const PLAIN_PATH = "scratch.txt";
const PLAIN_BODY = "plain file content";
const DRAFT = "Our goal is to talk about this ticket.";

function makeNote(path: string, body: string) {
  return {
    path,
    title: path.replace(/\.md$/, ""),
    note_type: "reference",
    tags: [],
    status: null,
    created: "2026-12-01",
    modified: "2026-12-02",
    source: null,
    summary: null,
    links: [],
    extra: {},
    body,
  };
}

const NOTES: Record<string, ReturnType<typeof makeNote>> = {
  [NOTE_PATH]: makeNote(NOTE_PATH, NOTE_BODY),
  [OTHER_NOTE_PATH]: makeNote(OTHER_NOTE_PATH, OTHER_NOTE_BODY),
};

/** Bodies passed to any write call that targeted `path`. */
function bodiesWrittenTo(path: string): unknown[] {
  const viaUpdate = mockApi.updateNote.mock.calls
    .filter(([params]) => params.path === path)
    .map(([params]) => params.body);
  const viaPlain = mockApi.writePlainFile.mock.calls
    .filter(([p]) => p === path)
    .map(([, body]) => body);
  const viaRaw = mockApi.writeRawNote.mock.calls
    .filter(([p]) => p === path)
    .map(([, body]) => body);
  return [...viaUpdate, ...viaPlain, ...viaRaw];
}

/** Let pending store promises settle, then run past the auto-save debounce. */
async function settleAndRunAutoSave() {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(5000);
}

async function openUntitledWithDraft(): Promise<string> {
  await useEditorStore.getState().openUntitledTab();
  const id = useTabStore.getState().activeTabId!;
  useEditorStore.getState().updateContent(DRAFT);
  return id;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useTabStore.getState().reset();
  useEditorStore.getState().clear();
  useNavigationStore.getState().reset();
  useGraphStore.getState().reset();
  useUndoStore.setState({ undoStack: [], redoStack: [], isProcessing: false });
  mockApi.moveFolder.mockResolvedValue(undefined);
  mockApi.getGraphTopology.mockResolvedValue({ nodes: [], edges: [] });
  mockApi.listWorkspaceFiles.mockResolvedValue([]);
  mockApi.listWorkspaceSymlinks.mockResolvedValue([]);
  mockApi.readNote.mockImplementation(async (path: string) => {
    const note = NOTES[path];
    if (!note) throw new Error(`not a note: ${path}`);
    return note;
  });
  mockApi.readPlainFile.mockImplementation(async (path: string) => ({
    path,
    body: PLAIN_BODY,
    binary: false,
  }));
  mockApi.updateNote.mockResolvedValue(undefined);
  mockApi.writePlainFile.mockResolvedValue(undefined);
  mockApi.writeRawNote.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("closing a dirty untitled tab never leaks its buffer into the next tab", () => {
  it("does not write the untitled body to the neighboring note", async () => {
    renderHook(() => useAutoSave());
    await useEditorStore.getState().openNote(NOTE_PATH);
    const untitledId = await openUntitledWithDraft();

    // "Discard" in the unsaved-changes dialog ends here.
    closeTabAndNavigateNext(untitledId);
    await settleAndRunAutoSave();

    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
    const editor = useEditorStore.getState();
    expect(useTabStore.getState().activeTabId).toBe(NOTE_PATH);
    expect(editor.activeNote?.path).toBe(NOTE_PATH);
    expect(editor.editedBody).toBeNull();
    expect(editor.isDirty).toBe(false);
    expect(useTabStore.getState().getTab(NOTE_PATH)?.editedBody).toBeNull();
    expect(useTabStore.getState().getTab(NOTE_PATH)?.isDirty).toBe(false);
  });

  it("does not write the untitled body to the neighboring plain file", async () => {
    renderHook(() => useAutoSave());
    await useEditorStore.getState().openPlainFile(PLAIN_PATH);
    const untitledId = await openUntitledWithDraft();

    closeTabAndNavigateNext(untitledId);
    await settleAndRunAutoSave();

    expect(bodiesWrittenTo(PLAIN_PATH)).toEqual([]);
    const editor = useEditorStore.getState();
    expect(editor.activePlainFile?.path).toBe(PLAIN_PATH);
    expect(editor.editedBody).toBeNull();
    expect(editor.isDirty).toBe(false);
  });

  it("does not replace the content of a neighboring untitled tab", async () => {
    await useEditorStore.getState().openUntitledTab();
    const firstId = useTabStore.getState().activeTabId!;
    useEditorStore.getState().updateContent("first untitled content");
    const secondId = await openUntitledWithDraft();

    closeTabAndNavigateNext(secondId);
    await settleAndRunAutoSave();

    expect(useTabStore.getState().activeTabId).toBe(firstId);
    expect(useEditorStore.getState().editedBody).toBe("first untitled content");
    expect(useTabStore.getState().getTab(firstId)?.editedBody).toBe("first untitled content");
  });

  it("does not leak into the neighbor when the untitled tab is saved as a new note", async () => {
    renderHook(() => useAutoSave());
    await useEditorStore.getState().openNote(NOTE_PATH);
    const untitledId = await openUntitledWithDraft();

    // CreateNoteDialog's save-as path: close the untitled tab, open the new note.
    useTabStore.getState().closeTab(untitledId);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    expect(useTabStore.getState().getTab(NOTE_PATH)?.editedBody).toBeNull();
    expect(useTabStore.getState().getTab(NOTE_PATH)?.isDirty).toBe(false);

    // Going back to the neighbor must show its own content and save nothing.
    await useEditorStore.getState().openNote(NOTE_PATH);
    await settleAndRunAutoSave();

    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
    expect(useEditorStore.getState().editedBody).toBeNull();
  });
});

/** What EditorPanel registers for the edit view of the tab in the buffer. */
function showView(tabId: string, pos: number, cursorPos: number) {
  registerEditorViewport(tabId, () => ({ scroll: { pos, offset: -5 }, cursorPos }));
}

describe("closing a note tab keeps the next tab's own state", () => {
  it("does not copy the closed note's view state into the next tab", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    showView(NOTE_PATH, 120, 7);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    showView(OTHER_NOTE_PATH, 900, 42);

    closeTabAndNavigateNext(OTHER_NOTE_PATH);
    await settleAndRunAutoSave();

    const editor = useEditorStore.getState();
    expect(editor.activeNote?.path).toBe(NOTE_PATH);
    expect(editor.scroll).toEqual({ pos: 120, offset: -5 });
    expect(editor.cursorPos).toBe(7);
    expect(useTabStore.getState().getTab(NOTE_PATH)?.title).toBe("Chapter II");
  });
});

describe("a tab keeps its scroll position across tab switches", () => {
  it("saves the view's position into the tab it leaves and restores it on return", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    showView(NOTE_PATH, 1840, 12);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);

    expect(useTabStore.getState().getTab(NOTE_PATH)?.scroll).toEqual({ pos: 1840, offset: -5 });
    expect(useEditorStore.getState().scroll).toEqual({ pos: 0, offset: 0 });

    showView(OTHER_NOTE_PATH, 300, 4);
    await useEditorStore.getState().openNote(NOTE_PATH);

    expect(useEditorStore.getState().scroll).toEqual({ pos: 1840, offset: -5 });
    expect(useEditorStore.getState().cursorPos).toBe(12);
    expect(useTabStore.getState().getTab(OTHER_NOTE_PATH)?.scroll.pos).toBe(300);
  });

  it("ignores a view that showed another tab than the buffer's", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    showView(OTHER_NOTE_PATH, 999, 9);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);

    expect(useTabStore.getState().getTab(NOTE_PATH)?.scroll.pos).toBe(0);
  });

  it("saves the position when a custom viewer tab replaced the view first", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    showView(NOTE_PATH, 520, 3);

    useTabStore.getState().openTab("board.canvas", "canvas", "board.canvas", null);
    await useEditorStore.getState().clearForCustomTab();

    expect(useTabStore.getState().getTab(NOTE_PATH)?.scroll.pos).toBe(520);
  });
});

describe("editor state follows the buffer's own tab, not the active tab", () => {
  it("keeps an untitled draft in its own tab when a custom viewer tab is activated", async () => {
    const untitledId = await openUntitledWithDraft();

    // TabBar activates a custom tab first and clears the editor afterwards.
    useTabStore.getState().openTab("board.canvas", "canvas", "board.canvas", null);
    await useEditorStore.getState().clearForCustomTab();

    expect(useTabStore.getState().getTab("board.canvas")?.editedBody).toBeNull();
    expect(useTabStore.getState().getTab("board.canvas")?.isDirty).toBe(false);
    expect(useTabStore.getState().getTab(untitledId)?.editedBody).toBe(DRAFT);
  });

  it("restores an untitled tab's own content after a neighboring untitled tab is closed", async () => {
    await useEditorStore.getState().openUntitledTab();
    const firstId = useTabStore.getState().activeTabId!;
    useEditorStore.getState().updateContent("first untitled content");
    const secondId = await openUntitledWithDraft();

    closeTabAndNavigateNext(secondId);
    await settleAndRunAutoSave();
    expect(useEditorStore.getState().untitledTabId).toBe(firstId);
    useEditorStore.getState().updateContent("first untitled content, edited");

    expect(useTabStore.getState().getTab(firstId)?.editedBody).toBe("first untitled content, edited");
  });
});

describe("a save that finishes after the editor moved to another file", () => {
  it("does not put the saved note back into the editor under the other tab", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    useEditorStore.getState().updateContent("edited chapter I");

    let finishSave: () => void = () => {};
    mockApi.updateNote.mockImplementationOnce(
      () => new Promise<void>((resolve) => { finishSave = resolve; }),
    );
    const save = useEditorStore.getState().saveNote();
    await vi.advanceTimersByTimeAsync(0);
    expect(useEditorStore.getState().savingInProgress).toBe(true);

    // Switch tabs while the write is in flight, then let the write finish.
    await useEditorStore.getState().openNote(NOTE_PATH);
    finishSave();
    await save;

    const editor = useEditorStore.getState();
    expect(editor.activeNote?.path).toBe(NOTE_PATH);
    expect(editor.editedBody).toBeNull();
    expect(editor.isDirty).toBe(false);
    expect(editor.savingInProgress).toBe(false);
    expect(useTabStore.getState().getTab(NOTE_PATH)?.title).toBe("Chapter II");
    expect(bodiesWrittenTo(OTHER_NOTE_PATH)).toEqual(["edited chapter I"]);
    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
    // The saved note's own tab is settled as clean.
    expect(useTabStore.getState().getTab(OTHER_NOTE_PATH)?.isDirty).toBe(false);
    expect(useTabStore.getState().getTab(OTHER_NOTE_PATH)?.editedBody).toBeNull();
  });
});

describe("closeAllTabsWithSave", () => {
  it("saves the active dirty note before closing", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().updateContent("last words");

    await closeAllTabsWithSave();

    expect(bodiesWrittenTo(NOTE_PATH)).toEqual(["last words"]);
    expect(useTabStore.getState().tabs).toEqual([]);
    expect(useEditorStore.getState().activeNote).toBeNull();
  });

  it("writes nothing when the active tab is a dirty untitled tab", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await openUntitledWithDraft();

    await closeAllTabsWithSave();

    expect(mockApi.updateNote).not.toHaveBeenCalled();
    expect(mockApi.writePlainFile).not.toHaveBeenCalled();
  });
});

describe("closeTabsToRightWithSave", () => {
  it("does not write a dirty untitled tab on the right into the tab that stays", async () => {
    renderHook(() => useAutoSave());
    await useEditorStore.getState().openNote(NOTE_PATH);
    await openUntitledWithDraft();

    await closeTabsToRightWithSave(NOTE_PATH);
    await settleAndRunAutoSave();

    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useEditorStore.getState().editedBody).toBeNull();
  });
});

describe("a buffer without an owner accepts no edits", () => {
  it("does not let a note that is still loading adopt text written during the load", async () => {
    renderHook(() => useAutoSave());
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);

    const opening = useEditorStore.getState().openNote(NOTE_PATH);
    await vi.advanceTimersByTimeAsync(0);
    // What PdfViewer's "copy selection to new note" does when the open is refused.
    const untitledId = await useEditorStore.getState().openUntitledTab();
    useEditorStore.getState().updateContent("pdf selection text");
    read.resolve(NOTES[NOTE_PATH]);
    await opening;
    await settleAndRunAutoSave();

    expect(untitledId).toBeNull();
    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useEditorStore.getState().editedBody).toBeNull();
    expect(useEditorStore.getState().isDirty).toBe(false);
  });

  it("resolves openUntitledTab to the id of the tab it opened", async () => {
    const untitledId = await useEditorStore.getState().openUntitledTab();

    expect(untitledId).toBe(useTabStore.getState().activeTabId);
    expect(useEditorStore.getState().untitledTabId).toBe(untitledId);
  });
});

describe("saves of plain files and raw notes that finish after a tab switch", () => {
  it("keeps the other tab's file in the editor after a plain-file save", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openPlainFile(PLAIN_PATH);
    useEditorStore.getState().updateContent("edited plain text");
    const write = deferred<void>();
    mockApi.writePlainFile.mockImplementationOnce(() => write.promise);
    const save = useEditorStore.getState().saveNote();
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    write.resolve();
    await save;

    const editor = useEditorStore.getState();
    expect(editor.activeNote?.path).toBe(NOTE_PATH);
    expect(editor.activePlainFile).toBeNull();
    expect(editor.editedBody).toBeNull();
    expect(editor.savingInProgress).toBe(false);
    expect(bodiesWrittenTo(PLAIN_PATH)).toEqual(["edited plain text"]);
    expect(useTabStore.getState().getTab(PLAIN_PATH)?.isDirty).toBe(false);
  });

  it("keeps the other tab's note in the editor after a raw-mode save", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    useEditorStore.getState().setViewMode("raw");
    await vi.advanceTimersByTimeAsync(0);
    useEditorStore.getState().updateRawContent("---\ntitle: Chapter I\n---\nraw edit");
    const write = deferred<void>();
    mockApi.writeRawNote.mockImplementationOnce(() => write.promise);
    const save = useEditorStore.getState().saveNote();
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    write.resolve();
    await save;

    const editor = useEditorStore.getState();
    expect(editor.activeNote?.path).toBe(NOTE_PATH);
    expect(editor.viewMode).toBe("edit");
    expect(editor.rawContent).toBeNull();
    expect(editor.isDirty).toBe(false);
    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
    expect(useTabStore.getState().getTab(NOTE_PATH)?.title).toBe("Chapter II");
  });
});

describe("external changes and conflicts", () => {
  it("ignores an external-change reload that finishes after the editor moved to another note", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const reload = useEditorStore.getState().markExternalChange();
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    read.resolve({ ...NOTES[OTHER_NOTE_PATH], body: "changed on disk" });
    await reload;

    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useEditorStore.getState().activeNote?.body).toBe(NOTE_BODY);
  });

  it("raises a conflict when the user types while the external change is being read", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const reload = useEditorStore.getState().markExternalChange();
    await vi.advanceTimersByTimeAsync(0);

    useEditorStore.getState().updateContent("typed during the reload");
    read.resolve({ ...NOTES[NOTE_PATH], body: "changed on disk" });
    await reload;

    const editor = useEditorStore.getState();
    expect(editor.conflictState).toBe("external-change");
    expect(editor.editedBody).toBe("typed during the reload");
    expect(editor.activeNote?.body).toBe(NOTE_BODY);
  });

  it("keeps a conflict visible after switching away and back", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().updateContent("my edit");
    await useEditorStore.getState().markExternalChange();
    expect(useTabStore.getState().getTab(NOTE_PATH)?.conflictState).toBe("external-change");
    mockApi.updateNote.mockRejectedValue(new Error("disk full"));

    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    await useEditorStore.getState().openNote(NOTE_PATH);

    expect(useEditorStore.getState().conflictState).toBe("external-change");
    expect(useEditorStore.getState().editedBody).toBe("my edit");
  });

  it("does not bring discarded edits back after accepting the external version", async () => {
    renderHook(() => useAutoSave());
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().updateContent("my edit, to be discarded");
    await useEditorStore.getState().markExternalChange();
    await useEditorStore.getState().resolveConflict("accept-theirs");
    const stash = useTabStore.getState().getTab(NOTE_PATH);
    expect(stash?.editedBody).toBeNull();
    expect(stash?.isDirty).toBe(false);
    expect(stash?.conflictState).toBe("none");

    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    await useEditorStore.getState().openNote(NOTE_PATH);
    await settleAndRunAutoSave();

    expect(useEditorStore.getState().editedBody).toBeNull();
    expect(useEditorStore.getState().isDirty).toBe(false);
    expect(useEditorStore.getState().conflictState).toBe("none");
    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
  });
});

describe("frontmatter edits", () => {
  it("keeps the undo history of a note across a tab switch", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().updateFrontmatter({ title: "" });
    expect(useTabStore.getState().getTab(NOTE_PATH)?.fmUndoStack).toHaveLength(1);

    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().undoFrontmatter();

    expect(useEditorStore.getState().editedFrontmatter).toBeNull();
    expect(useEditorStore.getState().isDirty).toBe(false);
  });
});

describe("moving the folder of the open plain file", () => {
  it("keeps later edits attached to the renamed tab", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openPlainFile("notes/todo.txt");
    useUndoStore.getState().pushAction({ kind: "move-folder", oldFolder: "archive", newFolder: "notes" });

    // Undo moves `notes/` back to `archive/` and must take the buffer along.
    await useUndoStore.getState().undo();
    await vi.advanceTimersByTimeAsync(0);
    expect(useEditorStore.getState().activePlainFile?.path).toBe("archive/todo.txt");
    useEditorStore.getState().updateContent("edited after the move");
    mockApi.writePlainFile.mockRejectedValue(new Error("disk full"));
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openPlainFile("archive/todo.txt");

    expect(useEditorStore.getState().editedBody).toBe("edited after the move");
    expect(useEditorStore.getState().isDirty).toBe(true);
    expect(mockApi.writePlainFile.mock.calls.every(([path]) => path === "archive/todo.txt")).toBe(true);
  });
});

describe("a load that lands after the editor moved on", () => {
  it("does not put a slow note next to the plain file opened meanwhile", async () => {
    renderHook(() => useAutoSave());
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const opening = useEditorStore.getState().openNote(NOTE_PATH);
    await vi.advanceTimersByTimeAsync(0);

    // The user clicks a PDF tab, then a plain file, before the read returns.
    useTabStore.getState().openTab("paper.pdf", "pdf", "paper.pdf", null);
    await useEditorStore.getState().clearForCustomTab();
    await useEditorStore.getState().openPlainFile(PLAIN_PATH);
    read.resolve(NOTES[NOTE_PATH]);
    await opening;
    useEditorStore.getState().updateContent("typed into the plain file");
    await settleAndRunAutoSave();

    const editor = useEditorStore.getState();
    expect(editor.activeNote).toBeNull();
    expect(editor.activePlainFile?.path).toBe(PLAIN_PATH);
    expect(useTabStore.getState().activeTabId).toBe(PLAIN_PATH);
    expect(bodiesWrittenTo(PLAIN_PATH)).toEqual(["typed into the plain file"]);
    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
  });

  it("does not reopen a note after all tabs were closed during its load", async () => {
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const opening = useEditorStore.getState().openNote(NOTE_PATH);
    await vi.advanceTimersByTimeAsync(0);

    await closeAllTabsWithSave();
    read.resolve(NOTES[NOTE_PATH]);
    await opening;

    expect(useEditorStore.getState().activeNote).toBeNull();
    expect(useTabStore.getState().tabs).toEqual([]);
  });

  it("does not land a note load in a buffer replaced from outside the store", async () => {
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const opening = useEditorStore.getState().openNote(NOTE_PATH);
    await vi.advanceTimersByTimeAsync(0);

    // What restoreSnapshot does on a segment switch.
    invalidatePendingEditorLoads();
    useEditorStore.setState({ activeNote: null, isLoading: false });
    read.resolve(NOTES[NOTE_PATH]);
    await opening;

    expect(useEditorStore.getState().activeNote).toBeNull();
    expect(useTabStore.getState().getTab(NOTE_PATH)).toBeUndefined();
  });

  it("does not open a slow plain file after a custom viewer tab was activated", async () => {
    const read = deferred<{ path: string; body: string; binary: boolean }>();
    mockApi.readPlainFile.mockImplementationOnce(() => read.promise);
    const opening = useEditorStore.getState().openPlainFile(PLAIN_PATH);
    await vi.advanceTimersByTimeAsync(0);

    useTabStore.getState().openTab("paper.pdf", "pdf", "paper.pdf", null);
    await useEditorStore.getState().clearForCustomTab();
    read.resolve({ path: PLAIN_PATH, body: PLAIN_BODY, binary: false });
    await opening;

    expect(useEditorStore.getState().activePlainFile).toBeNull();
    expect(useEditorStore.getState().isLoading).toBe(false);
    expect(useTabStore.getState().activeTabId).toBe("paper.pdf");
    expect(useTabStore.getState().getTab(PLAIN_PATH)).toBeUndefined();
  });

  it("does not restore an existing note tab after a custom viewer tab was activated", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const opening = useEditorStore.getState().openNote(NOTE_PATH);
    await vi.advanceTimersByTimeAsync(0);

    useTabStore.getState().openTab("paper.pdf", "pdf", "paper.pdf", null);
    await useEditorStore.getState().clearForCustomTab();
    read.resolve(NOTES[NOTE_PATH]);
    await opening;

    expect(useEditorStore.getState().activeNote).toBeNull();
    expect(useEditorStore.getState().isLoading).toBe(false);
    expect(useTabStore.getState().activeTabId).toBe("paper.pdf");
  });

  it("does not clear a note opened while a custom-tab switch was waiting on a save", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    useEditorStore.getState().updateContent("edited chapter I");
    const write = deferred<void>();
    mockApi.updateNote.mockImplementationOnce(() => write.promise);
    useTabStore.getState().openTab("paper.pdf", "pdf", "paper.pdf", null);
    const clearing = useEditorStore.getState().clearForCustomTab();
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    write.resolve();
    await clearing;

    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useTabStore.getState().activeTabId).toBe(NOTE_PATH);
    expect(bodiesWrittenTo(OTHER_NOTE_PATH)).toEqual(["edited chapter I"]);
    expect(bodiesWrittenTo(NOTE_PATH)).toEqual([]);
  });

  it("writes to the note when a note and a plain file are both set", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.setState({ activePlainFile: { path: PLAIN_PATH, body: PLAIN_BODY, binary: false } });
    useEditorStore.getState().updateContent("note text");

    await useEditorStore.getState().saveNote();

    expect(bodiesWrittenTo(NOTE_PATH)).toEqual(["note text"]);
    expect(bodiesWrittenTo(PLAIN_PATH)).toEqual([]);
  });
});

describe("async results for a file the editor no longer holds", () => {
  it("ignores a refresh that finishes after a tab switch", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const refresh = useEditorStore.getState().refreshActiveNote();
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    read.resolve({ ...NOTES[OTHER_NOTE_PATH], body: "refreshed" });
    await refresh;

    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
  });

  it("ignores an accept-theirs reload that finishes after a tab switch", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    useEditorStore.getState().updateContent("my edit");
    await useEditorStore.getState().markExternalChange();
    const read = deferred<ReturnType<typeof makeNote>>();
    mockApi.readNote.mockImplementationOnce(() => read.promise);
    const resolving = useEditorStore.getState().resolveConflict("accept-theirs");
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    read.resolve({ ...NOTES[OTHER_NOTE_PATH], body: "theirs" });
    await resolving;

    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useEditorStore.getState().activeNote?.body).toBe(NOTE_BODY);
  });

  it("does not switch another note to raw mode when a save-then-switch finishes late", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    useEditorStore.getState().updateContent("edited chapter I");
    const write = deferred<void>();
    mockApi.updateNote.mockImplementationOnce(() => write.promise);
    useEditorStore.getState().setViewMode("raw");
    await vi.advanceTimersByTimeAsync(0);

    await useEditorStore.getState().openNote(NOTE_PATH);
    write.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useEditorStore.getState().viewMode).toBe("edit");
    expect(useTabStore.getState().getTab(NOTE_PATH)?.viewMode).toBe("edit");
  });

  it("keeps the current note's view mode when another tab's raw fetch fails late", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);
    useEditorStore.getState().setViewMode("raw");
    await vi.advanceTimersByTimeAsync(0);
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().setViewMode("preview");
    const rawRead = deferred<never>();
    mockApi.readPlainFile.mockImplementationOnce(() => rawRead.promise);
    await useEditorStore.getState().openNote(OTHER_NOTE_PATH);

    await useEditorStore.getState().openNote(NOTE_PATH);
    rawRead.reject(new Error("gone"));
    await vi.advanceTimersByTimeAsync(0);

    expect(useEditorStore.getState().activeNote?.path).toBe(NOTE_PATH);
    expect(useEditorStore.getState().viewMode).toBe("preview");
    expect(useTabStore.getState().getTab(OTHER_NOTE_PATH)?.viewMode).toBe("edit");
  });
});

describe("edits with no file or untitled tab behind the buffer", () => {
  it("are dropped for raw content and frontmatter as well", async () => {
    useTabStore.getState().openTab("paper.pdf", "pdf", "paper.pdf", null);
    await useEditorStore.getState().clearForCustomTab();

    useEditorStore.getState().updateRawContent("raw text");
    useEditorStore.getState().updateFrontmatter({ title: "Stray" });

    const editor = useEditorStore.getState();
    expect(editor.rawContent).toBeNull();
    expect(editor.editedFrontmatter).toBeNull();
    expect(editor.isDirty).toBe(false);
    expect(useTabStore.getState().getTab("paper.pdf")?.isDirty).toBe(false);
  });
});

describe("renaming the open note while its buffer is dirty", () => {
  it("carries the unsaved edit over to the renamed tab", async () => {
    await useEditorStore.getState().openNote(NOTE_PATH);
    useEditorStore.getState().updateContent("unsaved edit");
    mockApi.updateNote.mockRejectedValue(new Error("disk full"));
    const renamed = "Chapter II renamed.md";
    NOTES[renamed] = makeNote(renamed, NOTE_BODY);

    try {
      // What a rename does once the backend has moved the file.
      useTabStore.getState().renamePath(NOTE_PATH, renamed);
      await useEditorStore.getState().openNote(renamed);
    } finally {
      delete NOTES[renamed];
    }

    const editor = useEditorStore.getState();
    expect(editor.activeNote?.path).toBe(renamed);
    expect(editor.editedBody).toBe("unsaved edit");
    expect(editor.isDirty).toBe(true);
  });
});
