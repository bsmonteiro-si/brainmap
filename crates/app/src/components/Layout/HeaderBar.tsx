import { RefreshCw, Settings } from "lucide-react";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useUIStore } from "../../stores/uiStore";
import { SegmentTabBar } from "./SegmentTabBar";

/**
 * The top row of the window, in place of the macOS title bar: window buttons,
 * segment tabs and actions. `data-tauri-drag-region` moves the window, and only
 * for a press on that very element, so the free space needs its own.
 */
export function HeaderBar() {
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const switchInProgress = useWorkspaceStore((s) => s.switchInProgress);
  const refreshSegment = useWorkspaceStore((s) => s.refreshSegment);

  return (
    <header className="header-bar" data-tauri-drag-region>
      <SegmentTabBar />
      <div className="header-bar-space" data-tauri-drag-region />
      <button
        className="header-bar-btn"
        onClick={refreshSegment}
        disabled={isLoading || switchInProgress}
        title="Refresh segment (Cmd+Shift+R)"
        aria-label="Refresh segment"
      >
        <RefreshCw size={14} className={isLoading ? "spin" : ""} />
      </button>
      <button
        className="header-bar-btn"
        onClick={() => useUIStore.getState().openSettings()}
        title="Settings (Cmd+,)"
        aria-label="Settings"
      >
        <Settings size={14} />
      </button>
    </header>
  );
}
