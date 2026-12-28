import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReadFailure } from "../../api/types";
import { ReadFailureBanner } from "./ReadFailureBanner";
import { useWorkspaceStore } from "../../stores/workspaceStore";

function failure(path: string, stale = false): ReadFailure {
  return { path, error: "Operation timed out", stale };
}

function show(failures: ReadFailure[]) {
  useWorkspaceStore.setState({
    info: { name: "W", root: "/w", node_count: 1, edge_count: 0, read_failures: failures },
    isLoading: false,
    switchInProgress: false,
    dismissedReadFailures: {},
  });
}

beforeEach(() => show([]));

describe("ReadFailureBanner", () => {
  it("renders nothing when every file was read", () => {
    render(<ReadFailureBanner />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lists each file with its reason and marks outdated notes", () => {
    show([failure("a.md"), failure("b.md", true)]);
    render(<ReadFailureBanner />);

    expect(screen.getByRole("alert").textContent).toContain("2 files could not be read");
    const [first, second] = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(first).toBe("a.md: Operation timed out");
    expect(second).toContain("showing the version loaded before");
  });

  it("counts the files beyond the first five", () => {
    show(["1", "2", "3", "4", "5", "6", "7"].map((n) => failure(`${n}.md`)));
    render(<ReadFailureBanner />);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(items[5].textContent).toBe("and 2 more");
  });

  it("retries the failed files and cannot be pressed while busy", () => {
    const retryReadFailures = vi.fn();
    show([failure("a.md")]);
    useWorkspaceStore.setState({ retryReadFailures });
    render(<ReadFailureBanner />);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retryReadFailures).toHaveBeenCalledOnce();

    act(() => useWorkspaceStore.setState({ isLoading: true }));
    expect(screen.getByRole("button", { name: "Trying..." })).toHaveProperty("disabled", true);
  });

  it("stays hidden after a dismissal until there is a new failure", () => {
    show([failure("a.md"), failure("z.md")]);
    render(<ReadFailureBanner />);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => useWorkspaceStore.getState().setReadFailures([failure("a.md")]));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => useWorkspaceStore.getState().setReadFailures([failure("a.md"), failure("b.md")]));
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
