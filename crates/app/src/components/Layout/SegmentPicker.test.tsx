import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockApi = { openWorkspace: vi.fn(), closeWorkspace: vi.fn() };
vi.mock("../../api/bridge", () => ({ getAPI: () => Promise.resolve(mockApi) }));

import { SegmentPicker } from "./SegmentPicker";
import { useSegmentStore } from "../../stores/segmentStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

beforeEach(() => {
  vi.clearAllMocks();
  useSegmentStore.setState({ segments: [], activeSegmentId: null, openSegmentIds: [] });
  useWorkspaceStore.setState({ info: null, openingPaths: [], openErrors: {}, switchInProgress: false });
  useSegmentStore.getState().addSegment("Slow", "/slow");
});

describe("SegmentPicker", () => {
  it("keeps a loading segment's card disabled after the home screen is left and shown again", async () => {
    mockApi.openWorkspace.mockReturnValue(new Promise(() => {}));
    const home = render(<SegmentPicker />);
    fireEvent.click(screen.getByRole("button", { name: /^■\s*Slow/ }));
    await screen.findByText("Opening...");
    home.unmount();

    render(<SegmentPicker />);
    const card = screen.getByRole("button", { name: /Opening/ });
    fireEvent.click(card);

    expect(card).toHaveProperty("disabled", true);
    expect(mockApi.openWorkspace).toHaveBeenCalledOnce();
  });

  it("closes a segment loaded in the background when its card is removed", async () => {
    const { id } = useSegmentStore.getState().segments[0];
    useSegmentStore.setState({ openSegmentIds: [id] });
    render(<SegmentPicker />);

    fireEvent.click(screen.getByRole("button", { name: 'Remove segment "Slow"' }));

    await waitFor(() => expect(useSegmentStore.getState().segments).toEqual([]));
    expect(mockApi.closeWorkspace).toHaveBeenCalledWith("/slow");
    expect(useSegmentStore.getState().openSegmentIds).toEqual([]);
  });

  it("shows why a segment could not be opened, also after a remount", async () => {
    mockApi.openWorkspace.mockRejectedValue(new Error("disk"));
    const home = render(<SegmentPicker />);
    fireEvent.click(screen.getByRole("button", { name: /^■\s*Slow/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("disk");
    home.unmount();

    render(<SegmentPicker />);

    expect(screen.getByRole("alert").textContent).toContain("disk");
  });
});
