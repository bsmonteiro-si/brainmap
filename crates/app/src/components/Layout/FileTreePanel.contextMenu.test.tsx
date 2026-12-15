import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const mockBuildTexPdf = vi.fn();

vi.mock("../../utils/texBuild", () => ({
  buildTexPdf: (path: string) => mockBuildTexPdf(path),
}));

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({}),
}));

vi.mock("../../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

vi.mock("@crabnebula/tauri-plugin-drag", () => ({ startDrag: vi.fn() }));

import { ContextMenu, type TreeNode } from "./FileTreePanel";
import { useGraphStore } from "../../stores/graphStore";
import { useUIStore } from "../../stores/uiStore";

function plainFile(fullPath: string): TreeNode {
  const name = fullPath.split("/").pop()!;
  return { name, fullPath, title: name, isFolder: false, children: [] };
}

function folder(fullPath: string): TreeNode {
  const name = fullPath.split("/").pop()!;
  return { name, fullPath, title: name, isFolder: true, children: [] };
}

/** What the create dialog was asked to make. */
function createDialogRequest() {
  const { createNoteDialogOpen, createNoteInitialPath, createFileKind } = useUIStore.getState();
  return { open: createNoteDialogOpen, path: createNoteInitialPath, kind: createFileKind };
}

function renderMenu(node: TreeNode | null) {
  const onClose = vi.fn();
  render(
    <ContextMenu state={{ x: 10, y: 10, node }} onClose={onClose} onDelete={() => {}} onRename={() => {}} />,
  );
  return { onClose };
}

describe("file tree context menu, Build PDF", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("offers Build PDF on a .tex file and starts the build for that path", () => {
    const { onClose } = renderMenu(plainFile("book/main.tex"));

    fireEvent.click(screen.getByText("Build PDF"));

    expect(mockBuildTexPdf).toHaveBeenCalledWith("book/main.tex");
    expect(onClose).toHaveBeenCalled();
  });

  it("offers Build PDF on an upper-case extension", () => {
    renderMenu(plainFile("MAIN.TEX"));

    expect(screen.getByText("Build PDF")).toBeTruthy();
  });

  it("does not offer Build PDF on other files", () => {
    renderMenu(plainFile("notes.txt"));

    expect(screen.queryByText("Build PDF")).toBeNull();
    expect(screen.getByText("Open in Default App")).toBeTruthy();
  });
});

describe("file tree context menu, new file of a fixed kind", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGraphStore.getState().reset();
    useUIStore.getState().closeCreateNoteDialog();
  });

  it("offers New LaTeX at Root right after New Canvas at Root on the empty area", () => {
    renderMenu(null);

    const labels = screen.getAllByText(/^New .* at Root$/).map((el) => el.textContent);

    expect(labels).toEqual([
      "New Note at Root",
      "New Drawing at Root",
      "New Canvas at Root",
      "New LaTeX at Root",
      "New Folder at Root",
    ]);
  });

  it("opens the create dialog for a LaTeX document named Untitled at the root", () => {
    const { onClose } = renderMenu(null);

    fireEvent.click(screen.getByText("New LaTeX at Root"));

    expect(createDialogRequest()).toEqual({ open: true, path: "Untitled", kind: "latex" });
    expect(onClose).toHaveBeenCalled();
  });

  it("proposes the first Untitled name no .tex file has taken", () => {
    useGraphStore.setState({ workspaceFiles: ["Untitled.tex", "Untitled-2.tex", "Untitled-3.canvas"] });
    renderMenu(null);

    fireEvent.click(screen.getByText("New LaTeX at Root"));

    expect(createDialogRequest().path).toBe("Untitled-3");
  });

  it("offers New LaTeX Here on a folder and proposes a name inside it", () => {
    // Two names taken at the root, one in the folder: only the folder's count.
    useGraphStore.setState({ workspaceFiles: ["Untitled.tex", "Untitled-2.tex", "book/Untitled.tex"] });
    renderMenu(folder("book"));

    fireEvent.click(screen.getByText("New LaTeX Here"));

    expect(createDialogRequest()).toEqual({ open: true, path: "book/Untitled-2", kind: "latex" });
  });

  it.each([
    ["New Drawing at Root", "excalidraw", ".excalidraw"],
    ["New Canvas at Root", "canvas", ".canvas"],
  ])("%s still asks for its own kind and skips its own taken names", (label, kind, ext) => {
    useGraphStore.setState({ workspaceFiles: [`Untitled${ext}`, "Untitled-2.tex"] });
    renderMenu(null);

    fireEvent.click(screen.getByText(label));

    expect(createDialogRequest()).toEqual({ open: true, path: "Untitled-2", kind });
  });

  it.each([
    ["New Drawing Here", "excalidraw", ".excalidraw"],
    ["New Canvas Here", "canvas", ".canvas"],
  ])("%s proposes a name inside the folder", (label, kind, ext) => {
    useGraphStore.setState({ workspaceFiles: [`Untitled${ext}`, `Untitled-2${ext}`, `book/Untitled${ext}`] });
    renderMenu(folder("book"));

    fireEvent.click(screen.getByText(label));

    expect(createDialogRequest()).toEqual({ open: true, path: "book/Untitled-2", kind });
  });
});
