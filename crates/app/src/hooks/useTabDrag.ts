import { useEffect, useRef, useState } from "react";

/** How far the pointer moves before a press on a tab becomes a drag. */
const DRAG_THRESHOLD_PX = 4;

interface TabDrag {
  tabId: string;
  /** The tab whose place the dragged one takes on release. */
  targetId: string | null;
  x: number;
  y: number;
}

interface TabDragOptions {
  /** Selector of the bar. Its tabs carry their id in `data-tab-id`. */
  bar: string;
  /** Ids of the tabs, in order, read when the pointer moves. */
  tabIds: () => string[];
  onReorder: (tabId: string, targetId: string) => void;
}

/** The tab a drag would drop on with the pointer over `el`: the tab under it,
 * or the last one when the pointer is in the bar's empty space. */
function dropTargetAt(el: EventTarget | null, draggedId: string, { bar, tabIds }: TabDragOptions): string | null {
  if (!(el instanceof Element) || !el.closest(bar)) return null;
  const ids = tabIds();
  const id = el.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId ?? ids[ids.length - 1];
  return id && id !== draggedId ? id : null;
}

/**
 * Tab reordering with mouse events. HTML5 drag and drop does not work here:
 * with `dragDropEnabled`, Tauri takes every native drag in the window for a file
 * drop from outside.
 */
export function useTabDrag(options: TabDragOptions) {
  const [drag, setDrag] = useState<TabDrag | null>(null);
  const endRef = useRef<(() => void) | null>(null);
  useEffect(() => () => endRef.current?.(), []);

  const startDrag = (e: React.MouseEvent, tabId: string) => {
    if (e.button !== 0 || e.ctrlKey || (e.target as HTMLElement).closest("button")) return;
    endRef.current?.();
    const { clientX: startX, clientY: startY } = e;
    let current: TabDrag | null = null;

    const onMove = (ev: MouseEvent) => {
      if (ev.buttons === 0) return end(); // released outside the window
      if (!current && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return;
      ev.preventDefault();
      document.body.classList.add("dragging-active");
      current = { tabId, targetId: dropTargetAt(ev.target, tabId, options), x: ev.clientX, y: ev.clientY };
      setDrag(current);
    };
    const onUp = () => {
      if (current?.targetId) options.onReorder(tabId, current.targetId);
      end();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!current || ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    };
    const end = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.classList.remove("dragging-active");
      endRef.current = null;
      setDrag(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", onKeyDown, true);
    endRef.current = end;
  };

  return { drag, startDrag };
}
