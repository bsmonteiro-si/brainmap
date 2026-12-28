import { useTabStore } from "./tabStore";
import { useEditorStore } from "./editorStore";
import { useGraphStore } from "./graphStore";
import { prepareToCloseTabs } from "./unsavedWork";

/**
 * Navigate to the current active tab after a close operation, or clear if none left.
 */
function navigateToActiveTab() {
  const { activeTabId, getTab } = useTabStore.getState();
  if (activeTabId) {
    const nextTab = getTab(activeTabId);
    if (nextTab) {
      if (nextTab.kind === "untitled") {
        useGraphStore.getState().selectNode(null);
        useEditorStore.getState().activateUntitledTab(activeTabId);
      } else if (nextTab.kind === "pdf" || nextTab.kind === "excalidraw" || nextTab.kind === "canvas" || nextTab.kind === "image" || nextTab.kind === "video" || nextTab.kind === "csv") {
        useGraphStore.getState().selectNode(null);
        useEditorStore.getState().clearForCustomTab();
      } else if (nextTab.kind === "note") {
        useGraphStore.getState().selectNode(activeTabId);
        useEditorStore.getState().openNote(activeTabId);
      } else {
        useGraphStore.getState().selectNode(null);
        useEditorStore.getState().openPlainFile(activeTabId);
      }
    }
  } else {
    useEditorStore.getState().clear();
    useGraphStore.getState().selectNode(null);
  }
}

/**
 * Close a tab and navigate to the next one (or clear the editor if none left).
 * Shared utility used by TabBar close button and Cmd+W handler.
 */
export function closeTabAndNavigateNext(id: string) {
  const tabStore = useTabStore.getState();
  const wasActive = tabStore.activeTabId === id;
  tabStore.closeTab(id);

  if (wasActive) {
    navigateToActiveTab();
  }
}

/** Close these tabs and no others, saving first. Asks before edits that cannot
 * be saved are lost. */
async function saveAndCloseTabs(ids: string[]) {
  if (!(await prepareToCloseTabs(ids))) return;
  const { activeTabId } = useTabStore.getState();
  for (const id of ids) useTabStore.getState().closeTab(id);
  // With no tab left, a note still loading must not appear either.
  const noneLeft = useTabStore.getState().tabs.length === 0;
  if (noneLeft || (activeTabId !== null && ids.includes(activeTabId))) {
    navigateToActiveTab();
  }
}

export function saveAndCloseTab(id: string) {
  return saveAndCloseTabs([id]);
}

export function closeAllTabsWithSave() {
  return saveAndCloseTabs(useTabStore.getState().tabs.map((t) => t.id));
}

export async function closeTabsToRightWithSave(id: string) {
  const { tabs } = useTabStore.getState();
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx < 0) return;
  await saveAndCloseTabs(tabs.slice(idx + 1).map((t) => t.id));
}
