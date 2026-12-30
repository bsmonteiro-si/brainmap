import { createPortal } from "react-dom";
import { Plus, RefreshCw, X } from "lucide-react";
import { useSegmentStore, type Segment } from "../../stores/segmentStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { pickFolderAsSegment } from "../../stores/segmentActions";
import { useTabDrag } from "../../hooks/useTabDrag";

/** Tabs of the open segments. Hidden while there is only one. */
export function SegmentTabBar() {
  const segments = useSegmentStore((s) => s.segments);
  const openSegmentIds = useSegmentStore((s) => s.openSegmentIds);
  const activeSegmentId = useSegmentStore((s) => s.activeSegmentId);
  const openingPaths = useWorkspaceStore((s) => s.openingPaths);
  const switchSegment = useWorkspaceStore((s) => s.switchSegment);
  const closeSegment = useWorkspaceStore((s) => s.closeSegment);
  const { drag, startDrag } = useTabDrag({
    bar: ".segment-tab-bar",
    tabIds: () => useSegmentStore.getState().openSegmentIds,
    onReorder: (id, targetId) => useSegmentStore.getState().reorderOpenSegment(id, targetId),
  });

  const tabs = openSegmentIds
    .map((id) => segments.find((s) => s.id === id))
    .filter((s): s is Segment => s !== undefined);
  if (tabs.length < 2) return null;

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
    <div className="segment-tab-bar" role="tablist" aria-label="Open segments">
      {tabs.map((segment, index) => {
        const isOpening = openingPaths.includes(segment.path);
        return (
          <div
            key={segment.id}
            data-tab-id={segment.id}
            role="tab"
            aria-selected={segment.id === activeSegmentId}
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
            {isOpening && <RefreshCw size={11} className="spin" aria-hidden />}
            <span className="segment-tab-name">{segment.name}</span>
            {isOpening && <span className="segment-tab-opening">Opening…</span>}
            <button
              className="segment-tab-close"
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
      <button
        className="segment-tab-add"
        onClick={pickFolderAsSegment}
        title="Open folder as segment"
        aria-label="Open folder as segment"
      >
        <Plus size={14} />
      </button>
      {drag && dragIndex >= 0 && createPortal(
        <div
          className="drag-ghost"
          style={{ position: "fixed", left: (drag.x + 12) / zoom, top: (drag.y - 8) / zoom, pointerEvents: "none", zIndex: 9999 }}
        >
          {tabs[dragIndex].name}
        </div>,
        document.body
      )}
    </div>
  );
}
