import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { NodeDto } from "../../api/types";
import { SearchPanel } from "./SearchPanel";
import { useGraphStore } from "../../stores/graphStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

function node(path: string, note_type: string): [string, NodeDto] {
  return [path, { path, title: path, note_type, tags: [], modified: null, summary: null }];
}

describe("SearchPanel", () => {
  it("filters by the offered types and by any other type the notes have", () => {
    useWorkspaceStore.setState({ noteTypes: ["concept", "summary"] });
    useGraphStore.setState({
      nodes: new Map([node("a.md", "concept"), node("b.md", "recipe"), node("c.md", "argument"), node("d", "folder")]),
    });

    render(<SearchPanel />);

    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["All Types", "concept", "summary", "argument", "recipe"]);
  });
});
