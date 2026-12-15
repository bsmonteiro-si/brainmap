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

function plainFile(fullPath: string): TreeNode {
  const name = fullPath.split("/").pop()!;
  return { name, fullPath, title: name, isFolder: false, children: [] };
}

function renderMenu(node: TreeNode) {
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
