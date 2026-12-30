import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";

export interface Segment {
  id: string;           // crypto.randomUUID() at creation
  name: string;         // user-defined label
  path: string;         // absolute folder path, no trailing slash
  lastOpenedAt: string; // ISO-8601, updated on every successful open
  createdAt: string;    // ISO-8601, immutable
}

interface SegmentStore {
  segments: Segment[];
  activeSegmentId: string | null;
  /** Segments that have a tab, in tab order. One of them may not be loaded: its
   * tab was restored from the last session, or its load is still running. */
  openSegmentIds: string[];

  /** Idempotent by path. Returns { segment, created: false } if path already exists. */
  addSegment: (name: string, path: string) => { segment: Segment; created: boolean };
  removeSegment: (id: string) => void;
  /** Updates lastOpenedAt to now. Call after a successful openWorkspace. */
  touchSegment: (id: string) => void;
  setActiveSegmentId: (id: string | null) => void;
  getSegmentByPath: (path: string) => Segment | undefined;
  /** Give a segment a tab, at the end (no-op if it has one). */
  addOpenSegment: (id: string) => void;
  /** Remove a segment's tab. */
  removeOpenSegment: (id: string) => void;
  /** Move a tab to the place of another one. */
  reorderOpenSegment: (id: string, targetId: string) => void;
  /** Get full Segment objects for all open segments. */
  getOpenSegments: () => Segment[];
}

const STORAGE_KEY = "brainmap:segments";
const OPEN_STORAGE_KEY = "brainmap:open-segments";

function normalizePath(rawPath: string): string {
  return rawPath.replace(/\/+$/, "");
}

function isValidSegment(s: unknown): s is Segment {
  return (
    typeof s === "object" && s !== null &&
    typeof (s as Segment).id === "string" &&
    typeof (s as Segment).name === "string" &&
    typeof (s as Segment).path === "string" &&
    typeof (s as Segment).lastOpenedAt === "string" &&
    typeof (s as Segment).createdAt === "string"
  );
}

export function loadStoredSegments(): Segment[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidSegment) : [];
  } catch {
    return [];
  }
}

function persistSegments(segments: Segment[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(segments));
}

/** Tabs of the last session, without segments that were removed since. */
export function loadStoredOpenIds(segments: Segment[]): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OPEN_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed)].filter((id) => segments.some((s) => s.id === id));
  } catch {
    return [];
  }
}

function persistOpenIds(ids: string[]): void {
  localStorage.setItem(OPEN_STORAGE_KEY, JSON.stringify(ids));
}

/** Pick top N segments for the dock menu, sorted by most recently opened. */
export function pickDockSegments(
  segments: Segment[],
  max = 10,
): { name: string; path: string }[] {
  return [...segments]
    .sort(
      (a, b) =>
        new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime(),
    )
    .slice(0, max)
    .map((s) => ({ name: s.name, path: s.path }));
}

/** Sync the macOS dock menu with current segments. Best-effort, never throws. */
async function syncDockMenu(segments: Segment[]): Promise<void> {
  try {
    await invoke("update_dock_menu", {
      segments: pickDockSegments(segments),
    });
  } catch {
    // Dock menu is a nice-to-have; silently ignore errors (e.g., non-macOS).
  }
}

const storedSegments = loadStoredSegments();
// Sync dock menu on app startup.
syncDockMenu(storedSegments);

export const useSegmentStore = create<SegmentStore>((set, get) => ({
  segments: storedSegments,
  activeSegmentId: null,
  openSegmentIds: loadStoredOpenIds(storedSegments),

  addSegment: (name, rawPath) => {
    const path = normalizePath(rawPath);
    const existing = get().segments.find((s) => s.path === path);
    if (existing) return { segment: existing, created: false };
    const segment: Segment = {
      id: crypto.randomUUID(),
      name,
      path,
      lastOpenedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    const next = [...get().segments, segment];
    persistSegments(next);
    syncDockMenu(next);
    set({ segments: next });
    return { segment, created: true };
  },

  removeSegment: (id) => {
    const { segments, activeSegmentId } = get();
    const next = segments.filter((s) => s.id !== id);
    const openSegmentIds = get().openSegmentIds.filter((openId) => openId !== id);
    persistSegments(next);
    persistOpenIds(openSegmentIds);
    syncDockMenu(next);
    set({
      segments: next,
      openSegmentIds,
      activeSegmentId: activeSegmentId === id ? null : activeSegmentId,
    });
  },

  touchSegment: (id) => {
    const next = get().segments.map((s) =>
      s.id === id ? { ...s, lastOpenedAt: new Date().toISOString() } : s
    );
    persistSegments(next);
    syncDockMenu(next);
    set({ segments: next });
  },

  setActiveSegmentId: (id) => set({ activeSegmentId: id }),

  getSegmentByPath: (rawPath) => {
    const path = normalizePath(rawPath);
    return get().segments.find((s) => s.path === path);
  },

  addOpenSegment: (id) => {
    const { openSegmentIds } = get();
    if (openSegmentIds.includes(id)) return;
    const next = [...openSegmentIds, id];
    persistOpenIds(next);
    set({ openSegmentIds: next });
  },

  removeOpenSegment: (id) => {
    const next = get().openSegmentIds.filter((i) => i !== id);
    persistOpenIds(next);
    set({ openSegmentIds: next });
  },

  reorderOpenSegment: (id, targetId) => {
    const next = [...get().openSegmentIds];
    const from = next.indexOf(id);
    const to = next.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return;
    next.splice(to, 0, ...next.splice(from, 1));
    persistOpenIds(next);
    set({ openSegmentIds: next });
  },

  getOpenSegments: () => {
    const { segments, openSegmentIds } = get();
    return openSegmentIds
      .map((id) => segments.find((s) => s.id === id))
      .filter((s): s is Segment => s !== undefined);
  },
}));
