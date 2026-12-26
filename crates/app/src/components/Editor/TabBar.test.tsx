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

describe("TabBar reordering", () => {
  const order = () => useTabStore.getState().tabs.map((t) => t.title);
  const tab = (name: RegExp) => screen.getByRole("tab", { name });
  const START = { button: 0, clientX: 10, clientY: 10 };
  const FAR = { buttons: 1, clientX: 200, clientY: 10 };

  beforeEach(() => {
    useTabStore.getState().openTab("boards/c.canvas", "canvas", "c.canvas", null);
    render(<TabBar />);
  });

  it("moves a tab to the right, to the place of the tab it is dropped on", () => {
    fireEvent.mouseDown(tab(/^a/), START);
    fireEvent.mouseMove(tab(/^b/), FAR);
    fireEvent.mouseUp(tab(/^b/));
    expect(order()).toEqual(["b.canvas", "a.canvas", "c.canvas"]);
  });

  it("moves a tab to the left", () => {
    fireEvent.mouseDown(tab(/^c/), START);
    fireEvent.mouseMove(tab(/^a/), FAR);
    fireEvent.mouseUp(tab(/^a/));
    expect(order()).toEqual(["c.canvas", "a.canvas", "b.canvas"]);
  });

  it("moves a tab to the end when dropped in the empty part of the bar", () => {
    fireEvent.mouseDown(tab(/^a/), START);
    fireEvent.mouseMove(screen.getByRole("tablist"), FAR);
    fireEvent.mouseUp(screen.getByRole("tablist"));
    expect(order()).toEqual(["b.canvas", "c.canvas", "a.canvas"]);
  });

  it.each([
    ["the pointer barely moves", () => fireEvent.mouseMove(tab(/^b/), { buttons: 1, clientX: 12, clientY: 10 })],
    ["Escape is pressed", () => { fireEvent.mouseMove(tab(/^b/), FAR); fireEvent.keyDown(document.body, { key: "Escape" }); }],
    ["the pointer leaves the bar", () => { fireEvent.mouseMove(tab(/^b/), FAR); fireEvent.mouseMove(document.body, FAR); }],
    ["the button was released outside the window", () => { fireEvent.mouseMove(tab(/^b/), FAR); fireEvent.mouseMove(tab(/^b/), { ...FAR, buttons: 0 }); }],
  ])("keeps the order when %s", (_, gesture) => {
    fireEvent.mouseDown(tab(/^a/), START);
    gesture();
    fireEvent.mouseUp(tab(/^b/));
    expect(order()).toEqual(["a.canvas", "b.canvas", "c.canvas"]);
  });

  it("shows the title next to the pointer only while dragging", () => {
    fireEvent.mouseDown(tab(/^a/), START);
    fireEvent.mouseMove(tab(/^b/), FAR);
    expect(screen.getByText("a.canvas")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByText("a.canvas")).toBeNull();
  });

  it("does not start a drag from the close button", () => {
    fireEvent.mouseDown(screen.getByRole("button", { name: "Close a.canvas" }), START);
    fireEvent.mouseMove(tab(/^b/), FAR);
    fireEvent.mouseUp(tab(/^b/));
    expect(order()).toEqual(["a.canvas", "b.canvas", "c.canvas"]);
  });

  it("does not use native drag, which Tauri treats as a file drop", () => {
    for (const el of screen.getAllByRole("tab")) expect(el.getAttribute("draggable")).toBeNull();
  });
});
