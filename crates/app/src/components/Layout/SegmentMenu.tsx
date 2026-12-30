import { useEffect, useRef, useState } from "react";
import { FolderPlus, Plus, X } from "lucide-react";
import { useSegmentStore } from "../../stores/segmentStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { pickFolderAsSegment } from "../../stores/segmentActions";
import { pickFolder } from "../../api/pickFolder";

/** Marks the button that opens the menu, whose click closes it again. */
export const MENU_TRIGGER = "data-segment-menu-trigger";

interface SegmentMenuProps {
  /** Distance from the left edge of the header, in its own pixels. */
  left: number;
  onClose: () => void;
}

/** The open segments with their paths, and the ways to add one. */
export function SegmentMenu({ left, onClose }: SegmentMenuProps) {
  const openSegmentIds = useSegmentStore((s) => s.openSegmentIds);
  const segments = useSegmentStore((s) => s.segments);
  const activeSegmentId = useSegmentStore((s) => s.activeSegmentId);
  const addSegment = useSegmentStore((s) => s.addSegment);
  const switchSegment = useWorkspaceStore((s) => s.switchSegment);
  const closeSegment = useWorkspaceStore((s) => s.closeSegment);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createPath, setCreatePath] = useState("");
  const [createNameTouched, setCreateNameTouched] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (!menuRef.current?.contains(target) && !target.closest(`[${MENU_TRIGGER}]`)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // Escape also leaves focus mode
      onClose();
    };
    // Capture: Tauri stops a press on a drag region before it bubbles up here.
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  const openSegments = openSegmentIds
    .map((id) => segments.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => s !== undefined);

  const handleAddSegment = () => {
    onClose();
    void pickFolderAsSegment();
  };

  const handleCreatePathChange = (value: string) => {
    setCreatePath(value);
    if (!createNameTouched) setCreateName(value.trim().split("/").filter(Boolean).pop() ?? "");
  };

  const handleCreateBrowse = async () => {
    try {
      const path = await pickFolder();
      if (path) handleCreatePathChange(path);
    } catch {
      // ignore
    }
  };

  const handleCreateSubmit = () => {
    const name = createName.trim();
    const path = createPath.trim();
    if (!name || !path) return;
    onClose();
    void switchSegment(addSegment(name, path).segment.id, { create: true });
  };

  return (
    // Moved to the left when it would pass the right edge of the header.
    <div className="segment-menu" style={{ left: `max(8px, min(${left}px, 100% - var(--segment-menu-width) - 8px))` }} ref={menuRef}>
      {openSegments.map((seg) => (
        <div
          key={seg.id}
          className={`segment-menu-item${seg.id === activeSegmentId ? " active" : ""}`}
          onClick={() => {
            onClose();
            void switchSegment(seg.id);
          }}
        >
          <span className="segment-menu-item-name">{seg.name}</span>
          <span className="segment-menu-item-path">{seg.path}</span>
          <button
            className="segment-menu-item-close"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              void closeSegment(seg.id);
            }}
            title={`Close "${seg.name}"`}
            aria-label={`Close "${seg.name}"`}
          >
            <X size={12} />
          </button>
        </div>
      ))}
      <div className="segment-menu-divider" />
      <button className="segment-menu-add" onClick={handleAddSegment}>
        <Plus size={14} />
        <span>Open Folder as Segment</span>
      </button>
      <button className="segment-menu-add" onClick={() => setShowCreateForm(!showCreateForm)}>
        <FolderPlus size={14} />
        <span>Create Folder as Segment</span>
      </button>
      {showCreateForm && (
        <div className="segment-create-form">
          <input
            className="segment-create-input"
            type="text"
            placeholder="Segment name"
            value={createName}
            onChange={(e) => { setCreateName(e.target.value); setCreateNameTouched(true); }}
            autoFocus
          />
          <div className="segment-create-row">
            <input
              className="segment-create-input"
              type="text"
              placeholder="/path/to/folder"
              value={createPath}
              onChange={(e) => handleCreatePathChange(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateSubmit()}
            />
            <button className="segment-create-browse" type="button" onClick={handleCreateBrowse}>
              Browse…
            </button>
          </div>
          <button
            className="segment-create-submit"
            onClick={handleCreateSubmit}
            disabled={!createName.trim() || !createPath.trim()}
          >
            Create
          </button>
        </div>
      )}
    </div>
  );
}
