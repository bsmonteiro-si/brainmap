import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const appWindow = vi.hoisted(() => ({
  fullscreen: false,
  onResize: () => {},
  stop: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isFullscreen: async () => appWindow.fullscreen,
    onResized: async (handler: () => void) => {
      appWindow.onResize = handler;
      return appWindow.stop;
    },
  }),
}));
vi.mock("../utils/logger", () => ({ log: { warn: vi.fn() } }));

const hasRoom = () => document.documentElement.classList.contains("has-window-controls");

async function hookOn(userAgent: string) {
  vi.resetModules();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  const { useWindowControls } = await import("./useWindowControls");
  return renderHook(() => useWindowControls());
}

beforeEach(() => {
  appWindow.fullscreen = false;
  appWindow.onResize = () => {};
  appWindow.stop.mockClear();
});

describe("useWindowControls", () => {
  it("makes room for the window buttons on macOS, except in full screen", async () => {
    const { unmount } = await hookOn("Macintosh; Intel Mac OS X");
    expect(hasRoom()).toBe(true);
    await waitFor(() => expect(appWindow.onResize.name).not.toBe("onResize"));

    appWindow.fullscreen = true;
    appWindow.onResize();
    await waitFor(() => expect(hasRoom()).toBe(false));
    appWindow.fullscreen = false;
    appWindow.onResize();
    await waitFor(() => expect(hasRoom()).toBe(true));

    unmount();
    expect(hasRoom()).toBe(false);
    expect(appWindow.stop).toHaveBeenCalledOnce();
  });

  it("lets open menus close on a press that Tauri takes to move the window", async () => {
    // As drag.js does, before the listeners that menus add later.
    const tauri = (e: MouseEvent) => {
      if ((e.target as Element).hasAttribute("data-tauri-drag-region")) e.stopImmediatePropagation();
    };
    const closeMenu = vi.fn();
    document.addEventListener("mousedown", tauri);
    document.addEventListener("mousedown", closeMenu);
    window.addEventListener("click", closeMenu);
    const region = document.body.appendChild(document.createElement("div"));
    region.setAttribute("data-tauri-drag-region", "");
    const { unmount } = await hookOn("Macintosh; Intel Mac OS X");

    region.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(closeMenu.mock.calls.map(([e]) => e.type)).toEqual(["mousedown", "click"]);

    unmount();
    region.remove();
    document.removeEventListener("mousedown", tauri);
    document.removeEventListener("mousedown", closeMenu);
    window.removeEventListener("click", closeMenu);
  });

  it("does nothing on other systems, which keep their title bar", async () => {
    const { unmount } = await hookOn("X11; Linux x86_64");
    expect(hasRoom()).toBe(false);
    unmount();
  });
});
