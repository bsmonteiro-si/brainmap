import { create } from "zustand";
import type { BrainMapAPI, ReadFailure, StatsDto, WorkspaceInfo } from "../api/types";
import { getAPI } from "../api/bridge";
import { useUIStore, registerWorkspaceStoreForUIStore } from "./uiStore";
import { useGraphStore } from "./graphStore";
import { setSegmentSwapInProgress, useEditorStore } from "./editorStore";
import { useSegmentStore } from "./segmentStore";
import { showAppToast, useUndoStore } from "./undoStore";
import { useNavigationStore } from "./navigationStore";
import { useTabStore } from "./tabStore";
import {
  cacheCurrentState,
  restoreCachedState,
  removeCachedState,
  hasCachedState,
  clearAllCachedState,
  cachedInfo,
  cachedTabs,
  currentTabs,
} from "./segmentStateCache";
import { mayDropSegment, settleEditorBuffer, waitForEditorIdle } from "./unsavedWork";
import { lockDrawings, saveOpenDrawings } from "./drawingSaves";
import { log } from "../utils/logger";
import { isDialogOpen } from "../utils/openDialog";
import { _clearCsvCache } from "../components/Editor/CsvViewer";

/** `superseded`: the segment is loaded, but the user asked for another one
 * meanwhile, so the screen was left alone. */
export type OpenOutcome =
  | { status: "opened" }
  | { status: "superseded" }
  | { status: "failed"; error: string };

const FAILURE_TOAST_MS = 10_000;

// ── Order of requests ─────────────────────────────────────────────────
// Loading a workspace can take minutes. The user can ask for another one in
// the meantime, and the last request wins, whatever order the loads end in.

let lastRequest = 0;
/** Request that put the current segment on screen. */
let shownRequest = 0;
const loadingRequests = new Set<number>();

function isSuperseded(request: number): boolean {
  if ([...loadingRequests].some((other) => other > request)) return true;
  // On the home screen nothing is left to protect: a load that ends there shows.
  return useWorkspaceStore.getState().info !== null && shownRequest > request;
}

/** Segments whose graph misses a refresh or an event that came while they were
 * not on screen, or while the screen was changing. */
const outdatedSnapshots = new Set<string>();

/** Segments shown so far, by workspace root. The root in events is the real
 * path of the folder, which differs from `Segment.path` behind a symlink. */
const segmentIdByRoot = new Map<string, string>();

export function segmentIdOfRoot(root: string): string | undefined {
  const { segments, getSegmentByPath } = useSegmentStore.getState();
  const id = segmentIdByRoot.get(root);
  // A segment that was removed and added again has another id.
  return segments.some((s) => s.id === id) ? id : getSegmentByPath(root)?.id;
}

/** For an event that arrives during a swap, when neither the stores nor the
 * snapshots can take it. */
export function markSegmentOutdated(root: string): void {
  const segmentId = segmentIdOfRoot(root);
  if (segmentId) outdatedSnapshots.add(segmentId);
}

function failureKey(failure: ReadFailure): string {
  return `${failure.path}:${failure.stale}`;
}

/** False once the user dismissed every failure in the list. */
export function hasNewReadFailures(info: WorkspaceInfo, dismissed: Record<string, string[]>): boolean {
  const keys = dismissed[info.root] ?? [];
  return info.read_failures.some((f) => !keys.includes(failureKey(f)));
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

/** The tab to show when `segmentId` closes: the nearest one that is ready to
 * show, else the nearest one. Right before left. */
function neighborSegment(segmentId: string): string | undefined {
  const ids = useSegmentStore.getState().getOpenSegments().map((s) => s.id);
  const at = ids.indexOf(segmentId);
  const byDistance = [...ids.slice(at + 1), ...ids.slice(0, Math.max(at, 0)).reverse()];
  return byDistance.find(hasCachedState) ?? byDistance[0];
}

async function waitForSwitch(): Promise<void> {
  while (useWorkspaceStore.getState().switchInProgress) {
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** Waits until another segment can take the screen: a dialog acts on the segment
 * it was opened in. */
async function waitForScreen(): Promise<void> {
  await waitForSwitch();
  while (isDialogOpen()) {
    await new Promise((r) => setTimeout(r, 50));
    await waitForSwitch();
  }
}

interface WorkspaceState {
  info: WorkspaceInfo | null;
  stats: StatsDto | null;
  isLoading: boolean;
  error: string | null;
  switchInProgress: boolean;
  /** The segment the user asked for last, shown or not. */
  requestedSegmentId: string | null;
  /** Paths of the segments being loaded. */
  openingPaths: string[];
  /** Last failure to open each path, until it is opened again. */
  openErrors: Record<string, string>;
  /** Failures the user dismissed, by workspace root. */
  dismissedReadFailures: Record<string, string[]>;
  noteTypes: string[];
  edgeTypes: string[];
  closeWorkspace: () => void;
  /** Shows a segment, loading it first if needed. Works from the home screen
   * and from another segment. Failures are reported to the user here.
   * `create` makes the folder if it is missing. `isClosing` is for leaving a
   * segment that is about to be closed: what is on screen is dropped. */
  switchSegment: (segmentId: string, opts?: { create?: boolean; isClosing?: boolean }) => Promise<OpenOutcome>;
  closeSegment: (segmentId: string) => Promise<void>;
  refreshStats: () => Promise<void>;
  refreshSegment: () => Promise<void>;
  /** Tries again to read only the files in `info.read_failures`. */
  retryReadFailures: () => Promise<void>;
  setReadFailures: (failures: ReadFailure[]) => void;
  dismissReadFailures: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  info: null,
  stats: null,
  isLoading: false,
  error: null,
  switchInProgress: false,
  requestedSegmentId: null,
  openingPaths: [],
  openErrors: {},
  dismissedReadFailures: {},
  noteTypes: [
    "concept", "book-note", "summary", "question", "reference",
    "evidence", "experiment", "person",
  ],
  edgeTypes: [
    "contains", "part-of", "causes", "supports", "contradicts",
    "extends", "depends-on", "exemplifies", "precedes", "leads-to",
    "evolved-from", "related-to", "authored-by", "sourced-from", "mentioned-in",
  ],

  closeWorkspace: () => {
    if (!get().info) return;
    // Persist custom file order before clearing state
    const wsRoot = get().info?.root;
    if (wsRoot) useUIStore.getState().saveCustomFileOrder(wsRoot);
    useEditorStore.getState().clear();
    useGraphStore.getState().reset();
    useUIStore.getState().resetWorkspaceState();
    useSegmentStore.getState().setActiveSegmentId(null);
    useUndoStore.getState().clear();
    useNavigationStore.getState().reset();
    useTabStore.getState().reset();
    clearAllCachedState();
    _clearCsvCache();
    outdatedSnapshots.clear();
    set({ info: null, stats: null, error: null, isLoading: false, requestedSegmentId: null });
  },

  switchSegment: async (segmentId, opts) => {
    const request = ++lastRequest;
    set({ requestedSegmentId: segmentId });
    if (get().switchInProgress || isDialogOpen()) {
      await waitForScreen();
      if (request !== lastRequest) return { status: "superseded" };
    }

    const segStore = useSegmentStore.getState();
    if (get().info && segStore.activeSegmentId === segmentId) {
      // The user wants to stay here, also when a load that is running ends.
      shownRequest = request;
      return { status: "opened" };
    }

    const target = segStore.segments.find((s) => s.id === segmentId);
    if (!target) {
      log.error("stores::workspace", "switchSegment: segment not found", { segmentId });
      return { status: "failed", error: "Segment not found" };
    }

    const fail = (e: unknown): OpenOutcome => {
      const error = String(e);
      log.error("stores::workspace", "failed to open segment", { path: target.path, error });
      set((s) => ({ openErrors: { ...s.openErrors, [target.path]: error } }));
      // The home screen shows the error on the segment's card.
      if (get().info) {
        showAppToast(`Could not open "${target.name}": ${error}`, { durationMs: FAILURE_TOAST_MS });
      }
      return { status: "failed", error };
    };

    // Runs when the segment is on screen, or is known not to get there.
    let stopOpening = () => {};

    // 1. Load. Nothing on screen changes, and the current segment stays usable.
    if (!hasCachedState(segmentId)) {
      const hasTab = () => useSegmentStore.getState().openSegmentIds.includes(segmentId);
      const hadTab = hasTab();
      segStore.addOpenSegment(segmentId);
      loadingRequests.add(request);
      set((s) => ({
        openingPaths: [...s.openingPaths, target.path],
        openErrors: withoutKey(s.openErrors, target.path),
      }));
      stopOpening = () => {
        if (!loadingRequests.delete(request)) return;
        set((s) => {
          const index = s.openingPaths.indexOf(target.path);
          return { openingPaths: s.openingPaths.filter((_, i) => i !== index) };
        });
      };
      try {
        log.info("stores::workspace", "opening workspace", { path: target.path });
        const api = await getAPI();
        await api.openWorkspace(target.path, { create: opts?.create });
      } catch (e) {
        stopOpening();
        if (!hasTab()) return { status: "superseded" };
        if (!hadTab) segStore.removeOpenSegment(segmentId);
        return fail(e);
      }

      await waitForScreen();
      if (!hasTab()) {
        log.info("stores::workspace", "segment closed while it was loading", { path: target.path });
        await closeInBackend(target.path);
        stopOpening();
        return { status: "superseded" };
      }
      if (isSuperseded(request)) {
        log.info("stores::workspace", "workspace loaded, another one was requested since", { path: target.path });
        stopOpening();
        return { status: "superseded" };
      }
    }

    // 2. Swap. Short, and the only part that touches what is on screen.
    set({ switchInProgress: true });
    const unlockDrawings = lockDrawings();
    try {
      const outgoingId = get().info ? useSegmentStore.getState().activeSegmentId : null;
      const outgoing = segStore.segments.find((s) => s.id === outgoingId);

      // A buffer that cannot be saved stays in the snapshot cached below. When
      // the segment is closing, `closeSegment` already saved it or was told to
      // discard it.
      const keepsOutgoing = outgoingId !== null && !opts?.isClosing;
      let allSaved = true;
      do {
        while (isDialogOpen()) await new Promise((r) => setTimeout(r, 50));
        const unsavedDrawings = keepsOutgoing ? await saveOpenDrawings() : [];
        if (unsavedDrawings.length > 0) throw new Error(`could not save ${unsavedDrawings.join(", ")}`);
        if (keepsOutgoing) allSaved = await settleEditorBuffer();
        // A save or a load that ends after the swap would mix the two segments.
        if (!(await waitForEditorIdle({ loads: true }))) throw new Error("a file is still being saved or read");
      } while (isDialogOpen()); // opened while the files were being saved
      setSegmentSwapInProgress(true);

      const api = await getAPI();
      const info = await api.switchWorkspace(target.path);
      let stats: StatsDto;
      try {
        stats = await api.getStats();
      } catch (e) {
        if (outgoing) await api.switchWorkspace(outgoing.path);
        throw e;
      }

      if (keepsOutgoing) cacheCurrentState(outgoingId);
      if (outgoing) useUIStore.getState().saveCustomFileOrder(outgoing.path);

      // Keyed by path, which the other segment can have too.
      _clearCsvCache();

      let needsTopology = true;
      useUIStore.setState({ canvasFullscreen: null });
      if (hasCachedState(segmentId)) {
        restoreCachedState(segmentId);
        needsTopology = outdatedSnapshots.delete(segmentId);
      } else {
        useEditorStore.getState().clear();
        useGraphStore.getState().reset();
        useUIStore.getState().resetWorkspaceState();
        useUIStore.getState().loadCustomFileOrder(target.path);
        useUndoStore.getState().clear();
        useNavigationStore.getState().reset();
        useTabStore.getState().reset();
      }
      setSegmentSwapInProgress(false);
      // The snapshot's own `info` misses what changed while it was cached.
      set((s) => ({ info, stats, isLoading: false, error: null, openErrors: withoutKey(s.openErrors, target.path) }));
      segmentIdByRoot.set(info.root, segmentId);
      segStore.addOpenSegment(segmentId);
      segStore.setActiveSegmentId(segmentId);
      segStore.touchSegment(segmentId);
      // Closing a tab does not cancel the load of another one the user asked for.
      if (!opts?.isClosing) shownRequest = request;
      log.info("stores::workspace", "workspace opened", { name: info.name, root: info.root, node_count: info.node_count, edge_count: info.edge_count, read_failures: info.read_failures.length });

      if (!allSaved && outgoing) {
        showAppToast(`"${outgoing.name}" has edits that could not be saved. They are kept in its open tab.`, { durationMs: FAILURE_TOAST_MS });
      }
      unlockDrawings();
      if (needsTopology) await useGraphStore.getState().loadTopology();
      return { status: "opened" };
    } catch (e) {
      const shownId = useSegmentStore.getState().activeSegmentId;
      if (shownId && outdatedSnapshots.delete(shownId)) void useGraphStore.getState().loadTopology();
      return fail(e);
    } finally {
      setSegmentSwapInProgress(false);
      unlockDrawings();
      stopOpening();
      set({ switchInProgress: false });
    }
  },

  closeSegment: async (segmentId: string) => {
    const segStore = useSegmentStore.getState();
    const targetSegment = segStore.segments.find((s) => s.id === segmentId);
    if (!targetSegment) return;

    // Asked again after each wait: another segment can take the screen meanwhile.
    const isActive = () => get().info !== null && useSegmentStore.getState().activeSegmentId === segmentId;
    if (isActive()) await settleEditorBuffer();
    const unsavedDrawings = isActive() ? await saveOpenDrawings() : [];
    await waitForSwitch();
    const tabs = isActive() ? currentTabs() : cachedTabs(segmentId);
    if (!(await mayDropSegment(tabs, isActive() ? unsavedDrawings : []))) return;
    await waitForSwitch();
    const root = (isActive() ? get().info : cachedInfo(segmentId))?.root;

    // Set when the next segment still has to be loaded, which can take minutes.
    // It is opened from the home screen, so that this one closes right away.
    let next: string | undefined;
    if (isActive()) {
      useUIStore.getState().saveCustomFileOrder(targetSegment.path);

      // Leave the segment before closing it in the backend. If the next one
      // cannot be shown, this one stays open.
      next = neighborSegment(segmentId);
      if (next && hasCachedState(next)) {
        const outcome = await get().switchSegment(next, { isClosing: true });
        if (outcome.status !== "opened") return;
        next = undefined;
      } else {
        get().closeWorkspace();
      }
    }

    segStore.removeOpenSegment(segmentId);
    removeCachedState(segmentId);
    outdatedSnapshots.delete(segmentId);
    if (root) set((s) => ({ dismissedReadFailures: withoutKey(s.dismissedReadFailures, root) }));
    // A load that is still running closes the workspace itself when it ends.
    if (!get().openingPaths.includes(targetSegment.path)) await closeInBackend(targetSegment.path);

    // Not when another segment is loading or about to show: the user asked for it.
    if (next && !get().info && !get().switchInProgress && get().openingPaths.length === 0) await get().switchSegment(next);
  },

  refreshStats: async () => {
    try {
      const api = await getAPI();
      const stats = await api.getStats();
      set({ stats });
    } catch (e) {
      log.error("stores::workspace", "failed to refresh stats", { error: String(e) });
    }
  },

  refreshSegment: () => reloadSegment("refresh", (api) => api.refreshWorkspace()),

  retryReadFailures: () => reloadSegment("read the files again", (api) => api.retryReadFailures()),

  setReadFailures: (failures) =>
    set((s) => (s.info ? { info: { ...s.info, read_failures: failures } } : {})),

  dismissReadFailures: () =>
    set((s) => {
      if (!s.info) return {};
      const keys = s.info.read_failures.map(failureKey);
      return { dismissedReadFailures: { ...s.dismissedReadFailures, [s.info.root]: keys } };
    }),
}));

async function closeInBackend(path: string): Promise<void> {
  try {
    const api = await getAPI();
    await api.closeWorkspace(path);
  } catch (e) {
    log.warn("stores::workspace", "backend close failed (continuing)", { path, error: String(e) });
  }
}

/** Runs a backend call that reloads the active segment and shows the result,
 * unless the user left the segment while it ran. */
async function reloadSegment(
  action: string,
  reload: (api: BrainMapAPI) => Promise<WorkspaceInfo>,
): Promise<void> {
  const { getState: get, setState: set } = useWorkspaceStore;
  if (!get().info || get().isLoading) return;
  const segmentId = useSegmentStore.getState().activeSegmentId;
  const wasLeft = async () => {
    // A switch in progress can still fail and leave this segment on screen.
    await waitForSwitch();
    return get().info === null || useSegmentStore.getState().activeSegmentId !== segmentId;
  };

  set({ isLoading: true, error: null });
  await settleEditorBuffer();
  if (await wasLeft()) return;
  try {
    const api = await getAPI();
    log.info("stores::workspace", "refreshing segment", { action });
    const info = await reload(api);
    if (await wasLeft()) {
      if (segmentId) outdatedSnapshots.add(segmentId);
      return;
    }
    const stats = await api.getStats();
    if (await wasLeft()) {
      if (segmentId) outdatedSnapshots.add(segmentId);
      return;
    }
    // What still cannot be read is news again, even if dismissed before.
    const dismissedReadFailures = withoutKey(get().dismissedReadFailures, info.root);
    set({ info, stats, isLoading: false, dismissedReadFailures });
    await useGraphStore.getState().loadTopology();

    // Reload active editor content to match the refreshed backend.
    // markExternalChange() silently re-reads if clean, shows conflict if dirty.
    useEditorStore.getState().markExternalChange();

    // For canvas/excalidraw tabs, bump reload key to trigger re-read
    const activeTab = useTabStore.getState().tabs.find(
      (t) => t.id === useTabStore.getState().activeTabId,
    );
    if (
      activeTab &&
      (activeTab.kind === "canvas" || activeTab.kind === "excalidraw" || activeTab.kind === "csv")
    ) {
      useUIStore.getState().bumpTabReloadKey(activeTab.path);
    }
    // Also handle left-panel canvas (opened via openCanvasInPanel, not as a tab)
    const activeCanvasPath = useUIStore.getState().activeCanvasPath;
    if (activeCanvasPath) {
      useUIStore.getState().bumpTabReloadKey(activeCanvasPath);
    }

    log.info("stores::workspace", "segment refreshed", {
      node_count: info.node_count,
      edge_count: info.edge_count,
      read_failures: info.read_failures.length,
    });
  } catch (e) {
    log.error("stores::workspace", "failed to refresh segment", { action, error: String(e) });
    if (await wasLeft()) return;
    set({ error: String(e), isLoading: false });
    showAppToast(`Could not ${action}: ${String(e)}`, { durationMs: FAILURE_TOAST_MS });
  }
}

// Register lazy workspace root getter for uiStore home note persistence
registerWorkspaceStoreForUIStore(() => useWorkspaceStore.getState().info?.root ?? null);
