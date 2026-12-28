import { describe, it, expect, vi, beforeEach } from "vitest";
import { Profiler } from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import type { NodeDto } from "../../api/types";

const mockMoveNote = vi.fn();
const mockMovePlainFile = vi.fn();

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({ moveNote: mockMoveNote, movePlainFile: mockMovePlainFile }),
}));

vi.mock("../../api/pickFolder", () => ({
  pickFolder: () => Promise.resolve(null),
}));

vi.mock("../../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

import { MoveToDialog } from "./MoveToDialog";
import { useGraphStore } from "../../stores/graphStore";
import { useUIStore } from "../../stores/uiStore";
import { useEditorStore } from "../../stores/editorStore";

function folderNode(path: string): NodeDto {
  return { path, title: path, note_type: "folder", tags: null, modified: null, summary: null };
}

describe("MoveToDialog", () => {
  beforeEach(() => {
    useGraphStore.getState().reset();
    useUIStore.getState().closeMoveDialog();
    useGraphStore.setState({
      nodes: new Map([["Notes", folderNode("Notes")]]),
      workspaceFiles: ["Notes/a.md", "experiments/run-1/out.log"],
    });
  });

  it("renders nothing without a target", () => {
    render(<MoveToDialog />);
    expect(screen.queryByPlaceholderText("Search folders...")).toBeNull();
  });

  it("does not re-render while closed when the file list changes", () => {
    let commits = 0;
    render(
      <Profiler id="move" onRender={() => { commits++; }}>
        <MoveToDialog />
      </Profiler>,
    );
    const afterMount = commits;
    act(() => {
      useGraphStore.setState({ workspaceFiles: [...useGraphStore.getState().workspaceFiles, "drafts/b.md"] });
    });
    expect(commits).toBe(afterMount);
  });

  it("clears a failed move's error when the target changes", async () => {
    mockMoveNote.mockRejectedValueOnce(new Error("disk full"));
    useGraphStore.setState({
      nodes: new Map([["Notes", folderNode("Notes")], ["Notes/a.md", { ...folderNode("Notes/a.md"), note_type: "concept" }]]),
    });
    useUIStore.getState().openMoveDialog({ path: "Notes/a.md", isFolder: false });
    render(<MoveToDialog />);
    fireEvent.click(screen.getByRole("button", { name: "experiments" }));
    await waitFor(() => expect(screen.getByText(/disk full/)).toBeTruthy());

    act(() => {
      useUIStore.getState().openMoveDialog({ path: "experiments/run-1/out.log", isFolder: false });
    });
    expect(screen.queryByText(/disk full/)).toBeNull();
  });

  it("does not move a file whose edits cannot be saved", async () => {
    const saveNote = vi.fn().mockResolvedValue(false);
    useEditorStore.setState({
      activePlainFile: { path: "experiments/run-1/out.log", body: "", binary: false },
      isDirty: true,
      saveNote,
    });
    useUIStore.getState().openMoveDialog({ path: "experiments/run-1/out.log", isFolder: false });
    render(<MoveToDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Notes" }));

    await waitFor(() => expect(screen.getByText(/could not be saved/)).toBeTruthy());
    expect(mockMovePlainFile).not.toHaveBeenCalled();
    useEditorStore.setState({ activePlainFile: null, isDirty: false });
  });

  it("lists folders from folder nodes and from the file list", () => {
    useUIStore.getState().openMoveDialog({ path: "Notes/a.md", isFolder: false });
    render(<MoveToDialog />);
    expect(screen.getByRole("button", { name: "Notes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "experiments" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "experiments/run-1" })).toBeTruthy();
  });

  it("shows a folder that appears in the file list while open", () => {
    useUIStore.getState().openMoveDialog({ path: "Notes/a.md", isFolder: false });
    render(<MoveToDialog />);
    act(() => {
      useGraphStore.setState({ workspaceFiles: [...useGraphStore.getState().workspaceFiles, "drafts/b.md"] });
    });
    expect(screen.getByRole("button", { name: "drafts" })).toBeTruthy();
  });

  it("clears the search when the target changes while open", () => {
    useUIStore.getState().openMoveDialog({ path: "Notes/a.md", isFolder: false });
    render(<MoveToDialog />);
    const search = screen.getByPlaceholderText("Search folders...") as HTMLInputElement;
    fireEvent.change(search, { target: { value: "exp" } });
    expect(search.value).toBe("exp");

    act(() => {
      useUIStore.getState().openMoveDialog({ path: "experiments/run-1/out.log", isFolder: false });
    });
    expect((screen.getByPlaceholderText("Search folders...") as HTMLInputElement).value).toBe("");
    expect(screen.getByText('Move "out.log"')).toBeTruthy();
  });
});
