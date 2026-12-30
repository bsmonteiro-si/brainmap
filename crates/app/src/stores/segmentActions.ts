import { pickFolder } from "../api/pickFolder";
import { useSegmentStore } from "./segmentStore";
import { useWorkspaceStore, type OpenOutcome } from "./workspaceStore";

/**
 * Open or switch to a segment by its folder path.
 * Used by the SegmentPicker and the dock menu event handler.
 */
export async function openSegmentByPath(path: string, opts?: { create?: boolean }): Promise<OpenOutcome> {
  const segment = useSegmentStore.getState().getSegmentByPath(path);
  if (!segment) return { status: "failed", error: "Segment not found" };
  return useWorkspaceStore.getState().switchSegment(segment.id, opts);
}

/**
 * Open a folder path as a new segment (or reuse existing if path matches).
 * Used by the SegmentPicker and the dock menu "Open Folder..." action.
 */
export async function openFolderAsSegment(path: string): Promise<OpenOutcome> {
  // Derive a display name from the last path component.
  const name = path.split("/").filter(Boolean).pop() ?? path;

  const { segment } = useSegmentStore.getState().addSegment(name, path);
  return openSegmentByPath(segment.path);
}

/** Asks for a folder and opens it as a segment. */
export async function pickFolderAsSegment(): Promise<void> {
  let path: string | null;
  try {
    path = await pickFolder();
  } catch {
    return;
  }
  if (path) await openFolderAsSegment(path);
}

/** Opens the segment that was on screen when the app was closed. The other tabs
 * of that session are loaded when the user goes to them. */
export async function restoreLastSegment(): Promise<void> {
  const [last] = useSegmentStore.getState().getOpenSegments()
    .sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt));
  if (last) await openSegmentByPath(last.path);
}

/** Goes to the tab on the right (1) or on the left (-1), around the ends. */
export async function showNeighborSegment(step: 1 | -1): Promise<void> {
  const { openSegmentIds: ids, activeSegmentId } = useSegmentStore.getState();
  const { requestedSegmentId, switchSegment } = useWorkspaceStore.getState();
  // From the tab asked for last, so that one that is slow or fails to load does
  // not block the way to the tabs after it.
  const from = [requestedSegmentId, activeSegmentId].find((id) => id !== null && ids.includes(id));
  if (!from || ids.length < 2) return;
  await switchSegment(ids[(ids.indexOf(from) + step + ids.length) % ids.length]);
}
