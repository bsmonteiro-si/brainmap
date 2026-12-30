import { useState, useRef, useLayoutEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useTabStore } from "../../stores/tabStore";
import { closeTabAndNavigateNext, saveAndCloseTab, closeAllTabsWithSave, closeTabsToRightWithSave } from "../../stores/tabActions";
import { useEditorStore } from "../../stores/editorStore";
import { useGraphStore } from "../../stores/graphStore";
import { useUIStore } from "../../stores/uiStore";
import { promptUnsavedChanges } from "../../stores/unsavedChangesPrompt";
import { useTabDrag } from "../../hooks/useTabDrag";
import { NoteTypeIcon } from "../Layout/fileTreeIcons";

const MENU_WIDTH = 200;

interface TabContextMenuState {
  x: number;
  y: number;
  tabId: string;
}

function TabContextMenu({
  state,
  onClose,
  onCloseTab,
}: {
  state: TabContextMenuState;
  onClose: () => void;
  onCloseTab: (e: React.MouseEvent, id: string) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const tabs = useTabStore((s) => s.tabs);

  const tabIdx = tabs.findIndex((t) => t.id === state.tabId);
  const isLast = tabIdx === tabs.length - 1;

  const [clampedPos, setClampedPos] = useState(() => ({
    x: Math.min(state.x, window.innerWidth - MENU_WIDTH - 8),
    y: Math.min(state.y, window.innerHeight - 60 - 8),
  }));

  useLayoutEffect(() => {
    const menuHeight = menuRef.current?.offsetHeight ?? 60;
    const cx = Math.min(state.x, window.innerWidth - MENU_WIDTH - 8);
    const cy = Math.min(state.y, window.innerHeight - menuHeight - 8);
    setClampedPos((prev) => (prev.x === cx && prev.y === cy ? prev : { x: cx, y: cy }));
  }, [state.x, state.y]);

  useLayoutEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const handleCloseThis = (e: React.MouseEvent) => {
    onClose();
    onCloseTab(e, state.tabId);
  };

  const handleCloseAll = () => {
    onClose();
    closeAllTabsWithSave();
  };

  const handleCloseToRight = () => {
    if (isLast) return;
    onClose();
    closeTabsToRightWithSave(state.tabId);
  };

  return createPortal(
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: clampedPos.x, top: clampedPos.y, width: MENU_WIDTH }}
    >
      <div className="context-menu-item" onClick={handleCloseThis}>Close This Tab</div>
      <div
        className={`context-menu-item${isLast ? " context-menu-item--disabled" : ""}`}
        onClick={handleCloseToRight}
      >
        Close Tabs to the Right
      </div>
      <div className="context-menu-separator" />
      <div className="context-menu-item" onClick={handleCloseAll}>Close All Tabs</div>
    </div>,
    document.body
  );
}

/** A double-click this soon after a close is ignored (TabBar.test.tsx waits past it). */
const DOUBLE_CLICK_AFTER_CLOSE_MS = 500;

export function TabBar() {
  const tabs = useTabStore((s) => s.tabs);
  const activeTabId = useTabStore((s) => s.activeTabId);
  const editorIsDirty = useEditorStore((s) => s.isDirty);

  const [ctxMenu, setCtxMenu] = useState<TabContextMenuState | null>(null);
  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);
  const { drag, startDrag } = useTabDrag({
    bar: ".tab-bar",
    tabIds: () => useTabStore.getState().tabs.map((t) => t.id),
    onReorder: (id, targetId) => useTabStore.getState().reorderTab(id, targetId),
  });
  /** When a tab was last closed; a double-click right after belongs to that close. */
  const lastCloseAt = useRef(0);

  if (tabs.length === 0) return null;

  const handleContextMenu = (e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    setCtxMenu({ x: e.clientX, y: e.clientY, tabId });
  };

  const handleActivate = (path: string) => {
    if (path === activeTabId) return;
    const tab = useTabStore.getState().getTab(path);
    if (!tab) return;
    if (tab.kind === "untitled") {
      useGraphStore.getState().selectNode(null);
      useEditorStore.getState().activateUntitledTab(path);
    } else if (tab.kind === "pdf" || tab.kind === "excalidraw" || tab.kind === "canvas" || tab.kind === "image" || tab.kind === "video" || tab.kind === "csv") {
      useGraphStore.getState().selectNode(null);
      useTabStore.getState().activateTab(path);
      useEditorStore.getState().clearForCustomTab();
    } else if (tab.kind === "note") {
      useGraphStore.getState().selectNode(path);
      useEditorStore.getState().openNote(path);
    } else {
      useGraphStore.getState().selectNode(null);
      useEditorStore.getState().openPlainFile(path);
    }
  };

  const handleClose = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    lastCloseAt.current = Date.now();
    const tabStore = useTabStore.getState();
    const tab = tabStore.getTab(id);

    // Untitled tab with content — prompt to save
    if (tab && tab.kind === "untitled") {
      // Capture body before any async operation to avoid stale reads
      const body = tab.id === activeTabId
        ? (useEditorStore.getState().editedBody ?? "")
        : (tab.editedBody ?? "");

      if (body.length > 0) {
        const action = await promptUnsavedChanges(id);
        if (action === "cancel") return;
        if (action === "save") {
          // Open Save-As dialog — if user cancels Save-As, the tab stays open (intentional)
          useUIStore.getState().openCreateNoteDialog({
            saveAsBody: body,
            saveAsTabId: id,
          });
          return;
        }
        // action === "discard" — fall through to close
      }
      closeTabAndNavigateNext(id);
      return;
    }

    // PDF tabs are never dirty — just close
    // Excalidraw tabs save via unmount cleanup in ExcalidrawEditor
    if (tab && (tab.kind === "pdf" || tab.kind === "excalidraw" || tab.kind === "canvas" || tab.kind === "image" || tab.kind === "video" || tab.kind === "csv")) {
      closeTabAndNavigateNext(id);
      return;
    }

    // Regular tab — save if active and dirty, then close
    saveAndCloseTab(id);
  };

  // Double-click on a tab toggles editor focus mode, like the ⤢ button in the
  // editor header. Not on the close button, and not right after a close: the
  // tab that slides under the pointer would get the second click.
  const handleDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".tab-close")) return;
    if (Date.now() - lastCloseAt.current < DOUBLE_CLICK_AFTER_CLOSE_MS) return;
    useUIStore.getState().toggleFocusMode();
  };

  const handleAuxClick = (e: React.MouseEvent, id: string) => {
    if (e.button === 1) {
      e.preventDefault();
      handleClose(e, id);
    }
  };

  const draggedTab = drag && tabs.find((t) => t.id === drag.tabId);
  const dropIndex = tabs.findIndex((t) => t.id === drag?.targetId);
  // The dragged tab takes the target's place, so moving right it lands after it.
  const dropsAfter = draggedTab ? tabs.indexOf(draggedTab) < dropIndex : false;
  const dropClass = ` tab-item--drop-target${dropsAfter ? " tab-item--drop-after" : ""}`;
  const zoom = parseFloat(document.documentElement.style.zoom || "1");

  const handleNewTab = () => {
    useEditorStore.getState().openUntitledTab();
  };

  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          data-tab-id={tab.id}
          role="tab"
          aria-selected={tab.id === activeTabId}
          className={`tab-item${tab.id === activeTabId ? " tab-item--active" : ""}${draggedTab === tab ? " tab-item--dragging" : ""}${index === dropIndex ? dropClass : ""}${tab.kind === "canvas" || tab.kind === "excalidraw" || tab.kind === "pdf" || tab.kind === "csv" ? ` tab-item--${tab.kind}` : ""}`}
          onMouseDown={(e) => startDrag(e, tab.id)}
          onClick={() => handleActivate(tab.id)}
          onDoubleClick={handleDoubleClick}
          onAuxClick={(e) => handleAuxClick(e, tab.id)}
          onContextMenu={(e) => handleContextMenu(e, tab.id)}
          title={tab.kind === "untitled" ? tab.title : tab.path}
        >
          <NoteTypeIcon noteType={tab.kind === "untitled" ? undefined : (tab.noteType ?? undefined)} fileName={tab.kind === "untitled" ? undefined : tab.path?.split("/").pop()} size={14} />
          <span className="tab-title">{(tab.kind === "canvas" || tab.kind === "excalidraw" || tab.kind === "pdf" || tab.kind === "image" || tab.kind === "csv") ? tab.title.replace(/\.[^.]+$/, "") : tab.title}</span>
          {tab.kind === "canvas" && <span className="tab-ext-badge tab-ext-badge--canvas">.canvas</span>}
          {tab.kind === "excalidraw" && <span className="tab-ext-badge tab-ext-badge--excalidraw">.excalidraw</span>}
          {tab.kind === "pdf" && <span className="tab-ext-badge tab-ext-badge--pdf">.pdf</span>}
          {tab.kind === "image" && <span className="tab-ext-badge tab-ext-badge--image">{tab.title.match(/\.[^.]+$/)?.[0] ?? ""}</span>}
          {tab.kind === "csv" && <span className="tab-ext-badge tab-ext-badge--csv">{tab.title.match(/\.[^.]+$/)?.[0] ?? ".csv"}</span>}
          {(tab.id === activeTabId && tab.kind !== "excalidraw" && tab.kind !== "pdf" && tab.kind !== "canvas" && tab.kind !== "image" && tab.kind !== "video" && tab.kind !== "csv" ? editorIsDirty : tab.isDirty) && <span className="tab-dirty-dot" />}
          <button
            className="tab-close"
            onClick={(e) => handleClose(e, tab.id)}
            aria-label={`Close ${tab.title}`}
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="tab-new-btn"
        onClick={handleNewTab}
        title="New untitled file"
        aria-label="New untitled file"
      >
        +
      </button>
      {drag && draggedTab && createPortal(
        <div
          className="drag-ghost"
          style={{ position: "fixed", left: (drag.x + 12) / zoom, top: (drag.y - 8) / zoom, pointerEvents: "none", zIndex: 9999 }}
        >
          {draggedTab.title}
        </div>,
        document.body
      )}
      {ctxMenu && (
        <TabContextMenu
          state={ctxMenu}
          onClose={closeCtxMenu}
          onCloseTab={handleClose}
        />
      )}
    </div>
  );
}
