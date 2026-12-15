import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateNoteDialog } from "./CreateNoteDialog";
import { useUIStore, type CreateFileKind } from "../../stores/uiStore";
import { useEditorStore } from "../../stores/editorStore";
import { useTabStore } from "../../stores/tabStore";
import { useGraphStore } from "../../stores/graphStore";
import { useNavigationStore } from "../../stores/navigationStore";
import { useUndoStore } from "../../stores/undoStore";
import { LATEX_SKELETON } from "../../utils/latexSkeleton";

// Real stores with a mocked API bridge that keeps files in memory, so the
// tests can assert what exists and what is open after the dialog has run.

const files = new Map<string, string>();

const mockApi = {
  createPlainFile: vi.fn(async (path: string, body?: string) => {
    if (files.has(path)) throw new Error(`File already exists: ${path}`);
    files.set(path, body ?? "");
    return path;
  }),
  writePlainFile: vi.fn(async (path: string, body: string) => {
    files.set(path, body);
  }),
  readPlainFile: vi.fn(async (path: string) => ({ path, body: files.get(path) ?? "", binary: false })),
  createNote: vi.fn(async (params: { path: string; body?: string }) => {
    files.set(params.path, params.body ?? "");
    return params.path;
  }),
  readNote: vi.fn(async (path: string) => ({
    path, title: "New Note", note_type: "concept", tags: [], status: null, created: "2026-12-15",
    modified: "2026-12-15", source: null, summary: null, links: [], extra: {}, body: files.get(path) ?? "",
  })),
};

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

function openDialog(kind: CreateFileKind, initialPath?: string) {
  useUIStore.getState().openCreateNoteDialog(initialPath);
  useUIStore.setState({ createFileKind: kind });
  render(<CreateNoteDialog />);
  return screen.getByLabelText("Path *");
}

function typePath(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function createButton() {
  return screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;
}

async function createAndWaitForClose() {
  fireEvent.click(createButton());
  await waitFor(() => expect(useUIStore.getState().createNoteDialogOpen).toBe(false));
}

beforeEach(() => {
  vi.clearAllMocks();
  files.clear();
  useTabStore.getState().reset();
  useEditorStore.getState().clear();
  useNavigationStore.getState().reset();
  useGraphStore.getState().reset();
  useUndoStore.setState({ undoStack: [], redoStack: [], isProcessing: false });
  useUIStore.getState().closeCreateNoteDialog();
  useUIStore.setState({ emptyFolders: new Set<string>() });
});

describe("CreateNoteDialog, LaTeX document", () => {
  it("shows only the path field", () => {
    openDialog("latex");

    expect(screen.getByText("Create LaTeX Document")).toBeTruthy();
    expect(screen.getByText(".tex extension added automatically")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Note" })).toBeNull();
    expect(screen.queryByRole("button", { name: "File" })).toBeNull();
    expect(screen.queryByLabelText("Body (optional)")).toBeNull();
    expect(screen.queryByLabelText("Title *")).toBeNull();
  });

  it("creates the document with the skeleton and opens it in a tab", async () => {
    const path = openDialog("latex");
    typePath(path, "book/Report");

    await createAndWaitForClose();

    expect(files.get("book/Report.tex")).toBe(LATEX_SKELETON);
    expect(useEditorStore.getState().activePlainFile).toMatchObject({ path: "book/Report.tex", body: LATEX_SKELETON });
    expect(useTabStore.getState().tabs.map((t) => [t.id, t.kind])).toEqual([["book/Report.tex", "plain-file"]]);
    expect(mockApi.writePlainFile).not.toHaveBeenCalled();
  });

  it("creates the document at the name the menu proposed", async () => {
    openDialog("latex", "Untitled-2");

    await createAndWaitForClose();

    expect([...files.keys()]).toEqual(["Untitled-2.tex"]);
  });

  it.each(["main.tex", "MAIN.TEX"])("does not add a second extension to %s", async (typed) => {
    const path = openDialog("latex");
    typePath(path, typed);

    await createAndWaitForClose();

    expect([...files.keys()]).toEqual([typed]);
  });

  it("leaves an existing document untouched and reports it", async () => {
    files.set("main.tex", "\\documentclass{book} my thesis");
    const path = openDialog("latex");
    typePath(path, "main");

    fireEvent.click(createButton());

    expect(await screen.findByText("File already exists: main.tex")).toBeTruthy();
    expect(files.get("main.tex")).toBe("\\documentclass{book} my thesis");
    expect(useUIStore.getState().createNoteDialogOpen).toBe(true);
    expect(useTabStore.getState().tabs).toEqual([]);
  });

  it.each([
    ["book/", "Path must end with a file name"],
    [".draft", "A LaTeX file name cannot start with a dot"],
    ["book/..", "A LaTeX file name cannot start with a dot"],
    ["a\tb", "A LaTeX file name cannot contain control characters"],
    ["a`b", "A LaTeX file name cannot contain `"],
    ["a$b", "A LaTeX file name cannot contain $"],
    ["50%", "A LaTeX file name cannot contain %"],
    ["a~b", "A LaTeX file name cannot contain ~"],
    ['a"b', 'A LaTeX file name cannot contain "'],
    ["a\\b", "A LaTeX file name cannot contain \\"],
  ])("refuses the path %j", (typed, message) => {
    const path = openDialog("latex");

    typePath(path, typed);

    expect(screen.getByText(message)).toBeTruthy();
    expect(createButton().disabled).toBe(true);
  });

  it("accepts a refused character in a folder name, since only the file name reaches latexmk", () => {
    const path = openDialog("latex");

    typePath(path, "50% done/report");

    expect(createButton().disabled).toBe(false);
  });
});

describe("CreateNoteDialog, empty-folder tracking", () => {
  it.each<[CreateFileKind, string, string]>([
    ["latex", "book/main", "book"],
    ["file", "book/config.json", "book"],
    ["note", "book/New-Note", "book"],
  ])("a %s created in a folder tracked as empty un-tracks that folder only", async (kind, typed, folder) => {
    useUIStore.setState({ emptyFolders: new Set([folder, "other"]) });
    const path = openDialog(kind);
    typePath(path, typed);

    await createAndWaitForClose();

    expect([...useUIStore.getState().emptyFolders]).toEqual(["other"]);
  });

  it("a document created at the root leaves tracked folders alone", async () => {
    useUIStore.setState({ emptyFolders: new Set(["book"]) });
    const path = openDialog("latex");
    typePath(path, "main");

    await createAndWaitForClose();

    expect([...useUIStore.getState().emptyFolders]).toEqual(["book"]);
  });
});
