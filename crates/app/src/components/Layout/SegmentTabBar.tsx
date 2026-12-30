import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Plus, RefreshCw, X } from "lucide-react";
import { useSegmentStore, type Segment } from "../../stores/segmentStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { pickFolderAsSegment } from "../../stores/segmentActions";
import { useTabDrag } from "../../hooks/useTabDrag";
import { MENU_TRIGGER, SegmentMenu } from "./SegmentMenu";

/** Backgrounds of the monograms, all light enough for dark text. */
const MONOGRAM_COLORS = ["#a78bfa", "#38bdf8", "#fb923c", "#4ade80", "#f472b6", "#facc15", "#2dd4bf", "#f87171"];

/** Tabs of the open segments, for the header. */
export function SegmentTabBar() {
  const segments = useSegmentStore((s) => s.segments);
  const openSegmentIds = useSegmentStore((s) => s.openSegmentIds);
  const activeSegmentId = useSegmentStore((s) => s.activeSegmentId);
  const openingPaths = useWorkspaceStore((s) => s.openingPaths);
  const switchSegment = useWorkspaceStore((s) => s.switchSegment);
  const closeSegment = useWorkspaceStore((s) => s.closeSegment);
  const { drag, startDrag } = useTabDrag({
    bar: ".header-bar",
    tabIds: () => useSegmentStore.getState().openSegmentIds,
    onReorder: (id, targetId) => useSegmentStore.getState().reorderOpenSegment(id, targetId),
  });

  const stripRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<HTMLDivElement>(null);
  /** Left edge of the open menu, or null. It is outside the strip, which clips. */
  const [menuLeft, setMenuLeft] = useState<number | null>(null);
  const closeMenu = useCallback(() => setMenuLeft(null), []);
  const toggleMenu = () => {
    const left = (activeTabRef.current?.offsetLeft ?? 0) - (stripRef.current?.scrollLeft ?? 0);
    setMenuLeft((open) => (open === null ? Math.max(left, 0) : null));
  };

  useEffect(() => {
    closeMenu();
    activeTabRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeSegmentId, closeMenu]);

  const tabs = openSegmentIds
    .map((id) => segments.find((s) => s.id === id))
    .filter((s): s is Segment => s !== undefined);
  const dragIndex = tabs.findIndex((t) => t.id === drag?.tabId);
  const dropIndex = tabs.findIndex((t) => t.id === drag?.targetId);
  const tabClass = (index: number) => [
    "segment-tab",
    tabs[index].id === activeSegmentId && "segment-tab--active",
    index === dragIndex && "segment-tab--dragging",
    // The dragged tab takes the target's place, so moving right it lands after it.
    index === dropIndex && (dragIndex < dropIndex ? "segment-tab--drop-after" : "segment-tab--drop-before"),
  ].filter(Boolean).join(" ");
  const zoom = parseFloat(document.documentElement.style.zoom || "1");

  return (
    <>
      <div className="segment-tab-bar" role="tablist" aria-label="Open segments" ref={stripRef}>
        {tabs.map((segment, index) => {
          const isActive = segment.id === activeSegmentId;
          const isOpening = openingPaths.includes(segment.path);
          return (
            <div
              key={segment.id}
              ref={isActive ? activeTabRef : undefined}
              data-tab-id={segment.id}
              role="tab"
              aria-selected={isActive}
              className={tabClass(index)}
              title={segment.path}
              onMouseDown={(e) => startDrag(e, segment.id)}
              onClick={() => switchSegment(segment.id)}
              onAuxClick={(e) => {
                if (e.button !== 1) return;
                e.preventDefault();
                closeSegment(segment.id);
              }}
            >
              <span
                className="segment-tab-monogram"
                style={{ background: MONOGRAM_COLORS[segments.indexOf(segment) % MONOGRAM_COLORS.length] }}
                aria-hidden
              >
                {isOpening ? <RefreshCw size={11} className="spin" /> : segment.name.charAt(0).toUpperCase()}
              </span>
              <span className="segment-tab-name">{segment.name}</span>
              {isOpening && <span className="segment-tab-opening">Opening…</span>}
              {isActive && (
                <button
                  className="segment-tab-btn"
                  {...{ [MENU_TRIGGER]: "" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleMenu();
                  }}
                  title="Segments"
                  aria-label="Segments"
                  aria-expanded={menuLeft !== null}
                >
                  <ChevronDown size={12} />
                </button>
              )}
              <button
                className="segment-tab-btn segment-tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  closeSegment(segment.id);
                }}
                aria-label={`Close segment "${segment.name}"`}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      {/* For screen readers, which announce changes only in an element that was already there. */}
      <span className="segment-tab-status" role="status">
        {tabs.filter((t) => openingPaths.includes(t.path)).map((t) => `Opening ${t.name}`).join(", ")}
      </span>
      <button
        className="header-bar-btn"
        onClick={() => void pickFolderAsSegment()}
        title="Open folder as segment"
        aria-label="Open folder as segment"
      >
        <Plus size={14} />
      </button>
      {menuLeft !== null && <SegmentMenu left={menuLeft} onClose={closeMenu} />}
      {drag && dragIndex >= 0 && createPortal(
        <div
          className="drag-ghost"
          style={{ position: "fixed", left: (drag.x + 12) / zoom, top: (drag.y - 8) / zoom, pointerEvents: "none", zIndex: 9999 }}
        >
          {tabs[dragIndex].name}
        </div>,
        document.body
      )}
    </>
  );
}
