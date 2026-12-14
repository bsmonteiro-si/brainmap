import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { NodeDto } from "../../api/types";

const mockListLinks = vi.fn();

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({ listLinks: mockListLinks }),
}));

vi.mock("../../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
import { useGraphStore } from "../../stores/graphStore";

const IGNORED_NOTE = /Contents of ignored folders .* are deleted too\./;

function note(path: string): NodeDto {
  return { path, title: path, note_type: "concept", tags: null, modified: null, summary: null };
}

function renderFolderDialog(fullPath: string) {
  render(
    <ConfirmDeleteDialog
      target={{ name: fullPath, fullPath, isFolder: true }}
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );
}

describe("ConfirmDeleteDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListLinks.mockResolvedValue([]);
    useGraphStore.getState().reset();
  });

  it("warns that ignored folders are deleted when the folder lists files", async () => {
    useGraphStore.setState({
      nodes: new Map([["proj/a.md", note("proj/a.md")]]),
      workspaceFiles: ["proj/a.md", "proj/data.csv"],
    });

    renderFolderDialog("proj");

    await waitFor(() => expect(screen.getByText(/other file/)).toBeTruthy());
    expect(screen.getByText(IGNORED_NOTE)).toBeTruthy();
  });

  it("warns that ignored folders are deleted when the folder lists nothing", async () => {
    useGraphStore.setState({ nodes: new Map(), workspaceFiles: ["elsewhere/x.txt"] });

    renderFolderDialog("proj");

    expect(
      await screen.findByText(/This folder has no notes or listed files and will be removed\./),
    ).toBeTruthy();
    expect(screen.getByText(IGNORED_NOTE)).toBeTruthy();
  });

  it("does not mention ignored folders when the folder is a symlink", async () => {
    useGraphStore.setState({
      nodes: new Map(),
      workspaceFiles: ["linked/data.csv"],
      workspaceSymlinks: new Set(["linked"]),
    });

    renderFolderDialog("linked");

    await waitFor(() => expect(screen.getByText(/other file/)).toBeTruthy());
    expect(screen.queryByText(IGNORED_NOTE)).toBeNull();
  });

  it("does not mention ignored folders when deleting a single file", () => {
    render(
      <ConfirmDeleteDialog
        target={{ name: "x.txt", fullPath: "x.txt", isFolder: false }}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.queryByText(IGNORED_NOTE)).toBeNull();
  });
});
