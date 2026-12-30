import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("../../api/bridge", () => ({ getAPI: () => Promise.resolve({}) }));
vi.mock("../../utils/logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { HeaderBar } from "./HeaderBar";
import { useUIStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

const INITIAL = useWorkspaceStore.getState();

beforeEach(() => { render(<HeaderBar />); });
afterEach(() => {
  cleanup();
  useWorkspaceStore.setState(INITIAL, true);
  useUIStore.getState().closeSettings();
});

describe("HeaderBar", () => {
  it("opens the settings", () => {
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(useUIStore.getState().settingsOpen).toBe(true);
  });

  it("refreshes the segment, but not while it loads or changes", () => {
    const refreshSegment = vi.fn(async () => {});
    act(() => useWorkspaceStore.setState({ refreshSegment }));
    const button = screen.getByRole("button", { name: "Refresh segment" });
    fireEvent.click(button);
    expect(refreshSegment).toHaveBeenCalledOnce();

    act(() => useWorkspaceStore.setState({ isLoading: true }));
    expect(button).toHaveProperty("disabled", true);
    act(() => useWorkspaceStore.setState({ isLoading: false, switchInProgress: true }));
    expect(button).toHaveProperty("disabled", true);
  });
});
