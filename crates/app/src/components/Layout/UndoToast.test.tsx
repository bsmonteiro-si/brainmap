import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { UndoToast } from "./UndoToast";
import { showAppToast, useUndoStore } from "../../stores/undoStore";

beforeEach(() => {
  vi.useFakeTimers();
  useUndoStore.setState({ toastMessage: null, toastKey: 0, toastDuration: null });
});

afterEach(() => {
  vi.useRealTimers();
});

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("UndoToast", () => {
  it("hides a toast after the default three seconds", () => {
    render(<UndoToast />);

    act(() => showAppToast("Saved"));
    expect(screen.getByText("Saved")).toBeTruthy();

    advance(2999);
    expect(screen.queryByText("Saved")).toBeTruthy();
    advance(1);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("keeps a toast for its own duration", () => {
    render(<UndoToast />);

    act(() => showAppToast("Build failed: x", { durationMs: 10_000 }));

    advance(9999);
    expect(screen.queryByText("Build failed: x")).toBeTruthy();
    advance(1);
    expect(screen.queryByText("Build failed: x")).toBeNull();
  });

  it("gives the default lifetime to a toast written straight to the store after a long one", () => {
    render(<UndoToast />);
    act(() => showAppToast("Build failed: x", { durationMs: 10_000 }));

    // The way the move, rename and import code paths raise their toasts.
    act(() => {
      useUndoStore.setState((prev) => ({ toastMessage: "Move failed: x", toastKey: prev.toastKey + 1 }));
    });

    expect(screen.queryByText("Build failed: x")).toBeNull();
    expect(screen.getByText("Move failed: x")).toBeTruthy();
    advance(3000);
    expect(screen.queryByText("Move failed: x")).toBeNull();
  });

  it("restarts the clock when the same message is shown again", () => {
    render(<UndoToast />);
    act(() => showAppToast("Saved"));
    advance(2000);

    act(() => showAppToast("Saved"));
    advance(2000);

    expect(screen.queryByText("Saved")).toBeTruthy();
  });
});
