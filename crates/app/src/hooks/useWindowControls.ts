import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { log } from "../utils/logger";

const isMac = navigator.userAgent.includes("Mac");

/** Height the window buttons take from the top, as in App.css. Zero without them. */
export function windowControlsHeight(): number {
  const root = document.documentElement;
  if (!root.classList.contains("has-window-controls")) return 0;
  return 42 / parseFloat(root.style.zoom || "1");
}

/**
 * The title bar of the window is transparent (`titleBarStyle: Overlay`), so on
 * macOS the window buttons float over the top left corner of the page. The class
 * `has-window-controls` on the root element makes room for them; in full screen
 * macOS hides them.
 */
export function useWindowControls(): void {
  useEffect(() => {
    // Tauri takes a press on a drag region to move the window and keeps it from
    // the document, where open menus listen for a press or a click outside them.
    const onMouseDown = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.hasAttribute("data-tauri-drag-region")) return;
      for (const type of ["mousedown", "click"]) {
        document.body.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      }
    };
    window.addEventListener("mousedown", onMouseDown, true);
    return () => window.removeEventListener("mousedown", onMouseDown, true);
  }, []);

  useEffect(() => {
    if (!isMac) return;
    const { classList } = document.documentElement;
    classList.add("has-window-controls");

    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const watch = async () => {
      const appWindow = getCurrentWindow();
      const update = async () => {
        const isFullscreen = await appWindow.isFullscreen();
        if (!cancelled) classList.toggle("has-window-controls", !isFullscreen);
      };
      const stop = await appWindow.onResized(() => void update());
      if (cancelled) stop();
      else unlisten = stop;
      await update();
    };
    watch().catch((e) => log.warn("window::controls", "full screen is not tracked", { error: String(e) }));

    return () => {
      cancelled = true;
      unlisten?.();
      classList.remove("has-window-controls");
    };
  }, []);
}
