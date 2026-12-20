import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({}),
}));

import { useUIStore } from "../../stores/uiStore";
import { useTabStore } from "../../stores/tabStore";
import { TabBar } from "./TabBar";

/** Longer than TabBar's 500 ms window after a close. */
const AFTER_CLOSE_WINDOW_MS = 600;

const UI_INITIAL = useUIStore.getState();
const TABS_INITIAL = useTabStore.getState();

/** A real double-click: two clicks, then the dblclick event. */
function doubleClick(el: Element) {
  fireEvent.click(el);
  fireEvent.click(el);
  fireEvent.doubleClick(el);
}

beforeEach(() => {
  localStorage.clear();
  useUIStore.setState(UI_INITIAL, true);
  useTabStore.setState(TABS_INITIAL, true);
  useTabStore.getState().openTab("boards/a.canvas", "canvas", "a.canvas", null);
  useTabStore.getState().openTab("boards/b.canvas", "canvas", "b.canvas", null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("TabBar double-click", () => {
  it("toggles editor focus mode on and off", () => {
    render(<TabBar />);
    const tab = screen.getByRole("tab", { name: /b/ });
    doubleClick(tab);
    expect(useUIStore.getState()).toMatchObject({ focusMode: true, leftPanelCollapsed: true });
    doubleClick(tab);
    expect(useUIStore.getState()).toMatchObject({ focusMode: false, leftPanelCollapsed: false });
  });

  it("activates an inactive tab and enters focus mode", () => {
    render(<TabBar />);
    expect(useTabStore.getState().activeTabId).toBe("boards/b.canvas");
    doubleClick(screen.getByRole("tab", { name: /^a/ }));
    expect(useTabStore.getState().activeTabId).toBe("boards/a.canvas");
    expect(useUIStore.getState().focusMode).toBe(true);
  });

  it("ignores a double-click on the close button", () => {
    render(<TabBar />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Close b.canvas" }));
    expect(useUIStore.getState().focusMode).toBe(false);
  });

  it("ignores a double-click that lands on the next tab right after a close", () => {
    vi.useFakeTimers();
    render(<TabBar />);
    fireEvent.click(screen.getByRole("button", { name: "Close a.canvas" }));
    fireEvent.doubleClick(screen.getByRole("tab", { name: /b/ }));
    expect(useUIStore.getState().focusMode).toBe(false);

    vi.advanceTimersByTime(AFTER_CLOSE_WINDOW_MS);
    fireEvent.doubleClick(screen.getByRole("tab", { name: /b/ }));
    expect(useUIStore.getState().focusMode).toBe(true);
  });
});
