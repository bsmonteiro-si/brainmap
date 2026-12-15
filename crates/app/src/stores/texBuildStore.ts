import { create } from "zustand";

/**
 * LaTeX builds this window has started and not yet heard back from.
 *
 * App-wide on purpose: a build belongs to the backend process, not to a
 * segment, and keeps running across segment switches and workspace close. The
 * store therefore has no `reset()` and is not part of `SegmentSnapshot`.
 */
interface TexBuildState {
  /** Workspace-relative path of each requested build, one entry per request. */
  building: string[];
  begin: (path: string) => void;
  end: (path: string) => void;
}

export const useTexBuildStore = create<TexBuildState>((set) => ({
  building: [],
  begin: (path) => set((s) => ({ building: [...s.building, path] })),
  end: (path) =>
    set((s) => {
      const index = s.building.indexOf(path);
      return index === -1 ? s : { building: s.building.filter((_, i) => i !== index) };
    }),
}));

/** Text for the build indicator, or null when nothing is building. */
export function texBuildLabel(building: string[]): string | null {
  const paths = [...new Set(building)];
  if (paths.length === 0) return null;
  if (paths.length === 1) return `Building ${paths[0].split("/").pop()}…`;
  return `Building ${paths.length} LaTeX documents…`;
}
