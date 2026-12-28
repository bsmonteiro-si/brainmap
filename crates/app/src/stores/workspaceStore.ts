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
} from "./segmentStateCache";
import { mayDropTabs, settleEditorBuffer, waitForEditorIdle } from "./unsavedWork";
import { log } from "../utils/logger";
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

/** For an event that arrives during a swap, when neither the stores nor the
 * snapshots can take it. */
export function markSegmentOutdated(root: string): void {
  const segment = useSegmentStore.getState().getSegmentByPath(root);
  if (segment) outdatedSnapshots.add(segment.id);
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

async function waitForSwitch(): Promise<void> {
  while (useWorkspaceStore.getState().switchInProgress) {
    await new Promise((r) => setTimeout(r, 20));
  }
}

interface WorkspaceState {
  info: WorkspaceInfo | null;
  stats: StatsDto | null;
  isLoading: boolean;
  error: string | null;
  switchInProgress: boolean;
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
   * and from another segment. Failures are reported to the user here. */
  switchSegment: (segmentId: string, opts?: { skipOutgoingCache?: boolean }) => Promise<OpenOutcome>;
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
  openingPaths: [],
  openErrors: {},
  dismissedReadFailures: {},
  noteTypes: [
    "concept", "book-note", "question", "reference", "index",
    "argument", "evidence", "experiment", "person", "project",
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
    set({ info: null, stats: null, error: null, isLoading: false });
  },

  switchSegment: async (segmentId: string, opts?: { skipOutgoingCache?: boolean }) => {
    const segStore = useSegmentStore.getState();
    if (get().info && segStore.activeSegmentId === segmentId) return { status: "opened" };
    if (get().switchInProgress) return { status: "superseded" };

    const target = segStore.segments.find((s) => s.id === segmentId);
    if (!target) {
      log.error("stores::workspace", "switchSegment: segment not found", { segmentId });
      return { status: "failed", error: "Segment not found" };
    }

    const request = ++lastRequest;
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

    // 1. Load. Nothing on screen changes, and the current segment stays usable.
    if (!hasCachedState(segmentId)) {
      loadingRequests.add(request);
      set((s) => ({
        openingPaths: [...s.openingPaths, target.path],
        openErrors: withoutKey(s.openErrors, target.path),
      }));
      try {
        log.info("stores::workspace", "opening workspace", { path: target.path });
        const api = await getAPI();
        await api.openWorkspace(target.path);
      } catch (e) {
        return fail(e);
      } finally {
        loadingRequests.delete(request);
        set((s) => {
          const index = s.openingPaths.indexOf(target.path);
          return { openingPaths: s.openingPaths.filter((_, i) => i !== index) };
        });
      }
      // Loaded, so it can be switched to and closed even if it is not shown now.
      segStore.addOpenSegment(segmentId);

      await waitForSwitch();
      if (isSuperseded(request)) {
        log.info("stores::workspace", "workspace loaded, another one was requested since", { path: target.path });
        return { status: "superseded" };
      }
    }

    // 2. Swap. Short, and the only part that touches what is on screen.
    set({ switchInProgress: true });
    try {
      const outgoingId = get().info ? useSegmentStore.getState().activeSegmentId : null;
      const outgoing = segStore.segments.find((s) => s.id === outgoingId);

      // A buffer that cannot be saved stays in the snapshot cached below. When
      // the segment is closing, `closeSegment` already saved it or was told to
      // discard it.
      const keepsOutgoing = outgoingId !== null && !opts?.skipOutgoingCache;
      const allSaved = !keepsOutgoing || (await settleEditorBuffer());
      // A save or a load that ends after the swap would mix the two segments.
      if (!(await waitForEditorIdle({ loads: true }))) throw new Error("a file is still being saved or read");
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

      let needsTopology = true;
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
      segStore.addOpenSegment(segmentId);
      segStore.setActiveSegmentId(segmentId);
      segStore.touchSegment(segmentId);
      shownRequest = request;
      log.info("stores::workspace", "workspace opened", { name: info.name, root: info.root, node_count: info.node_count, edge_count: info.edge_count, read_failures: info.read_failures.length });

      if (!allSaved && outgoing) {
        showAppToast(`"${outgoing.name}" has edits that could not be saved. They are kept in its open tab.`, { durationMs: FAILURE_TOAST_MS });
      }
      if (needsTopology) await useGraphStore.getState().loadTopology();
      return { status: "opened" };
    } catch (e) {
      const shownId = useSegmentStore.getState().activeSegmentId;
      if (shownId && outdatedSnapshots.delete(shownId)) void useGraphStore.getState().loadTopology();
      return fail(e);
    } finally {
      setSegmentSwapInProgress(false);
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
    await waitForSwitch();
    const tabs = isActive() ? useTabStore.getState().tabs : cachedTabs(segmentId);
    if (!(await mayDropTabs(tabs))) return;
    await waitForSwitch();
    const root = (isActive() ? get().info : cachedInfo(segmentId))?.root;

    if (isActive()) {
      useUIStore.getState().saveCustomFileOrder(targetSegment.path);

      // Leave the segment before closing it in the backend. If the next one
      // cannot be shown, this one stays open.
      const next = segStore.getOpenSegments().filter((s) => s.id !== segmentId).pop()?.id;
      if (next) {
        // skipOutgoingCache: true — we don't need to cache the closing segment
        const outcome = await get().switchSegment(next, { skipOutgoingCache: true });
        if (outcome.status !== "opened") return;
      } else {
        get().closeWorkspace();
      }
    }

    segStore.removeOpenSegment(segmentId);
    removeCachedState(segmentId);
    outdatedSnapshots.delete(segmentId);
    if (root) set((s) => ({ dismissedReadFailures: withoutKey(s.dismissedReadFailures, root) }));
    try {
      const api = await getAPI();
      await api.closeWorkspace(targetSegment.path);
    } catch (e) {
      log.warn("stores::workspace", "closeSegment: backend close failed (continuing)", { error: String(e) });
    }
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
