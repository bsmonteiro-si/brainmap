import { useSegmentStore } from "./segmentStore";
import { useWorkspaceStore, type OpenOutcome } from "./workspaceStore";

/**
 * Open or switch to a segment by its folder path.
 * Used by the SegmentPicker and the dock menu event handler.
 */
export async function openSegmentByPath(path: string): Promise<OpenOutcome> {
  const segment = useSegmentStore.getState().getSegmentByPath(path);
  if (!segment) return { status: "failed", error: "Segment not found" };
  return useWorkspaceStore.getState().switchSegment(segment.id);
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
