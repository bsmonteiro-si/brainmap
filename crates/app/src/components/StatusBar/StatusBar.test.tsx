import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { StatusBar } from "./StatusBar";
import { useEditorStore } from "../../stores/editorStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import type { NoteDetail } from "../../api/types";

const NOTE = {
  path: "a/b.md", title: "B", note_type: "concept", tags: [], status: null, created: "2026-01-01",
  modified: "2026-01-01", source: null, summary: null, links: [], extra: {}, body: "  two words\n",
} as unknown as NoteDetail;

afterEach(() => {
  cleanup();
  useEditorStore.getState().clear();
  useWorkspaceStore.setState({ info: null });
});

describe("StatusBar", () => {
  it("shows the size of the segment, and the open note while there is one", () => {
    useWorkspaceStore.setState({ info: { name: "a", root: "/a", node_count: 423, edge_count: 1276, read_failures: [] } });
    render(<StatusBar />);
    expect(screen.getByRole("contentinfo").textContent).toBe("423 notes · 1276 links");

    act(() => useEditorStore.setState({ activeNote: NOTE }));
    expect(screen.getByText("a/b.md")).toBeTruthy();
    expect(screen.getByText("2 words")).toBeTruthy();

    act(() => useEditorStore.setState({ editedBody: "one", isDirty: true }));
    expect(screen.getByText("(unsaved)")).toBeTruthy();
    expect(screen.getByText("1 word")).toBeTruthy();
  });
});
