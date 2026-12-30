import { currentEditorTabId, hasSavesInFlight, isSegmentSwapInProgress, useEditorStore } from "./editorStore";
import { useSegmentStore } from "./segmentStore";
import { useTabStore, type TabState } from "./tabStore";
import { showAppToast } from "./undoStore";
import { confirmDiscardEdits } from "./unsavedChangesPrompt";

const SAY_WAITING_AFTER_MS = 2000;
/** Longer than a cloud folder takes to give up on a file. */
const MAX_WAIT_MS = 90_000;
const MAX_SAVES = 3;

/** Waits until no save is running and, with `loads`, no file is being opened.
 * Returns false if one never ended. */
export async function waitForEditorIdle(opts?: { loads?: boolean }): Promise<boolean> {
  const start = Date.now();
  let saying = false;
  const isBusy = () => {
    const { savingInProgress, isLoading } = useEditorStore.getState();
    return savingInProgress || hasSavesInFlight() || (opts?.loads === true && isLoading);
  };
  while (isBusy()) {
    const waited = Date.now() - start;
    if (waited > MAX_WAIT_MS) return false;
    if (waited > SAY_WAITING_AFTER_MS && !saying) {
      saying = true;
      showAppToast("Waiting for a file to be saved or read...", { durationMs: 5000 });
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  return true;
}

/** Saves the editor buffer. Returns false when it still holds edits that are
 * not on disk. An untitled buffer has no file, so it always settles. */
export async function settleEditorBuffer(): Promise<boolean> {
  if (!(await waitForEditorIdle())) return false;
  const editor = useEditorStore.getState;
  if (editor().isUntitledTab) return true;
  // More than once, for what is typed while a save runs.
  for (let i = 0; i < MAX_SAVES && editor().isDirty; i++) {
    if ((await editor().saveNote()) === false) break;
    if (!(await waitForEditorIdle())) return false;
  }
  return !editor().isDirty;
}

/** Tabs whose edits exist only in memory. Untitled tabs have their own prompt
 * and the custom editors save when they unmount. */
export function tabsWithUnsavedEdits(tabs: TabState[]): TabState[] {
  return tabs.filter((t) => t.isDirty && (t.kind === "note" || t.kind === "plain-file"));
}

/** Call before dropping `tabs`. Returns false when the user wants to keep
 * edits that could not be saved. */
export async function mayDropTabs(tabs: TabState[]): Promise<boolean> {
  const unsaved = tabsWithUnsavedEdits(tabs);
  if (unsaved.length === 0) return true;
  return confirmDiscardEdits(unsaved.map((t) => t.title));
}

/** Call before closing a segment with `tabs`. Also counts the untitled tabs with
 * text, which closing the segment drops, and `drawings` that could not be saved. */
export async function mayDropSegment(tabs: TabState[], drawings: string[]): Promise<boolean> {
  const untitled = tabs.filter((t) => t.kind === "untitled" && (t.editedBody ?? "").trim() !== "");
  const unsaved = [...tabsWithUnsavedEdits(tabs), ...untitled].map((t) => t.title);
  if (unsaved.length + drawings.length === 0) return true;
  return confirmDiscardEdits([...unsaved, ...drawings]);
}

/** Saves the open buffer if it is one of the tabs about to close, then asks
 * about what is still unsaved in any of them. Returns false when they must stay
 * open, also because the user went to another segment meanwhile. */
export async function prepareToCloseTabs(ids: string[]): Promise<boolean> {
  const segmentId = useSegmentStore.getState().activeSegmentId;
  const wasLeft = () => isSegmentSwapInProgress() || useSegmentStore.getState().activeSegmentId !== segmentId;
  const closing = () => useTabStore.getState().tabs.filter((t) => ids.includes(t.id));

  const { activeTabId } = useTabStore.getState();
  if (activeTabId !== null && ids.includes(activeTabId)) await settleEditorBuffer();
  // A tab in the background can have a save that started before it was left.
  else if (closing().some((t) => t.isDirty)) await waitForEditorIdle();
  if (wasLeft()) return false;

  if (!(await mayDropTabs(closing()))) return false;
  if (wasLeft()) return false;

  // Moving to another tab would try to save the discarded edits again.
  const bufferOwner = currentEditorTabId();
  if (bufferOwner !== null && ids.includes(bufferOwner) && !useEditorStore.getState().isUntitledTab) {
    useEditorStore.setState({
      isDirty: false, editedBody: null, editedFrontmatter: null, rawContent: null, _rawDirty: false,
    });
  }
  return true;
}
