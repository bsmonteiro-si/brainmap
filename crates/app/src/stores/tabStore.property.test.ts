import { describe, it, expect, beforeEach } from "vitest";
import fc from "fast-check";
import { useTabStore } from "./tabStore";

// ── Arbitraries ──────────────────────────────────────────────────

const arbPath = fc.stringMatching(/^[a-z]{1,6}\/[a-z]{1,8}\.md$/);

const arbKind = fc.constantFrom(
  "note" as const, "plain-file" as const, "pdf" as const,
  "excalidraw" as const, "canvas" as const, "image" as const, "video" as const,
);

const arbTitle = fc.string({ minLength: 1, maxLength: 20 });

const arbNoteType = fc.oneof(
  fc.constantFrom("concept", "question", "reference"),
  fc.constant(null as string | null),
);

interface OpenOp { type: "open"; path: string; kind: "note" | "plain-file" | "pdf" | "excalidraw" | "canvas" | "image" | "video"; title: string; noteType: string | null }
interface CloseOp { type: "close"; index: number }
interface ActivateOp { type: "activate"; index: number }
interface CloseAllOp { type: "closeAll" }
interface ReorderOp { type: "reorder"; fromIndex: number; toIndex: number }

type TabOp = OpenOp | CloseOp | ActivateOp | CloseAllOp | ReorderOp;

const arbOpenOp: fc.Arbitrary<OpenOp> = fc.record({
  type: fc.constant("open" as const),
  path: arbPath,
  kind: arbKind,
  title: arbTitle,
  noteType: arbNoteType,
});

const arbCloseOp: fc.Arbitrary<CloseOp> = fc.record({
  type: fc.constant("close" as const),
  index: fc.nat({ max: 20 }),
});

const arbActivateOp: fc.Arbitrary<ActivateOp> = fc.record({
  type: fc.constant("activate" as const),
  index: fc.nat({ max: 20 }),
});

const arbCloseAllOp: fc.Arbitrary<CloseAllOp> = fc.constant({ type: "closeAll" as const });

const arbReorderOp: fc.Arbitrary<ReorderOp> = fc.record({
  type: fc.constant("reorder" as const),
  fromIndex: fc.nat({ max: 20 }),
  toIndex: fc.nat({ max: 20 }),
});

const arbTabOp: fc.Arbitrary<TabOp> = fc.oneof(
  { weight: 5, arbitrary: arbOpenOp },
  { weight: 3, arbitrary: arbCloseOp },
  { weight: 3, arbitrary: arbActivateOp },
  { weight: 1, arbitrary: arbCloseAllOp },
  { weight: 2, arbitrary: arbReorderOp },
);

// ── Helpers ──────────────────────────────────────────────────────

function applyOp(op: TabOp) {
  const store = useTabStore.getState();
  const { tabs } = store;

  switch (op.type) {
    case "open":
      store.openTab(op.path, op.kind, op.title, op.noteType);
      break;
    case "close":
      if (tabs.length > 0) {
        const idx = op.index % tabs.length;
        store.closeTab(tabs[idx].id);
      }
      break;
    case "activate":
      if (tabs.length > 0) {
        const idx = op.index % tabs.length;
        store.activateTab(tabs[idx].id);
      }
      break;
    case "closeAll":
      store.closeAllTabs();
      break;
    case "reorder":
      if (tabs.length >= 2) {
        const from = op.fromIndex % tabs.length;
        const to = op.toIndex % tabs.length;
        store.reorderTab(tabs[from].id, tabs[to].id);
      }
      break;
  }
}

// ── Tests ────────────────────────────────────────────────────────

describe("tabStore property-based tests", () => {
  beforeEach(() => {
    useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });
  });

  describe("activeTabId always valid", () => {
    it("after any sequence of operations, activeTabId is null or in tabs", () => {
      fc.assert(
        fc.property(
          fc.array(arbTabOp, { minLength: 1, maxLength: 30 }),
          (ops) => {
            useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });

            for (const op of ops) {
              applyOp(op);
            }

            const { tabs, activeTabId } = useTabStore.getState();
            if (tabs.length === 0) {
              expect(activeTabId).toBeNull();
            } else {
              expect(activeTabId).not.toBeNull();
              expect(tabs.some((t) => t.id === activeTabId)).toBe(true);
            }
          },
        ),
        { numRuns: 200 },
      );
    });
  });

  describe("no duplicate tab IDs", () => {
    it("after any sequence of opens, no two tabs share an ID", () => {
      fc.assert(
        fc.property(
          fc.array(arbOpenOp, { minLength: 1, maxLength: 30 }),
          (ops) => {
            useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });

            for (const op of ops) {
              applyOp(op);
            }

            const { tabs } = useTabStore.getState();
            const ids = tabs.map((t) => t.id);
            expect(ids.length).toBe(new Set(ids).size);
          },
        ),
        { numRuns: 200 },
      );
    });

    it("mixed operations never produce duplicate IDs", () => {
      fc.assert(
        fc.property(
          fc.array(arbTabOp, { minLength: 1, maxLength: 30 }),
          (ops) => {
            useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });

            for (const op of ops) {
              applyOp(op);
            }

            const { tabs } = useTabStore.getState();
            const ids = tabs.map((t) => t.id);
            expect(ids.length).toBe(new Set(ids).size);
          },
        ),
        { numRuns: 200 },
      );
    });
  });

  describe("closeTab removes exactly one tab", () => {
    it("closing a tab reduces count by one and removes its ID", () => {
      fc.assert(
        fc.property(
          fc.array(arbOpenOp, { minLength: 1, maxLength: 15 }),
          fc.nat(),
          (openOps, closeIdxRaw) => {
            useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });

            for (const op of openOps) {
              applyOp(op);
            }

            const before = useTabStore.getState().tabs;
            if (before.length === 0) return; // nothing to close

            const closeIdx = closeIdxRaw % before.length;
            const closedId = before[closeIdx].id;
            const beforeLen = before.length;

            useTabStore.getState().closeTab(closedId);

            const after = useTabStore.getState();
            expect(after.tabs.length).toBe(beforeLen - 1);
            expect(after.tabs.some((t) => t.id === closedId)).toBe(false);
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe("closeAllTabs empties everything", () => {
    it("after any opens, closeAllTabs produces empty state", () => {
      fc.assert(
        fc.property(
          fc.array(arbTabOp, { minLength: 1, maxLength: 20 }),
          (ops) => {
            useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });

            for (const op of ops) {
              applyOp(op);
            }

            useTabStore.getState().closeAllTabs();

            const { tabs, activeTabId } = useTabStore.getState();
            expect(tabs).toHaveLength(0);
            expect(activeTabId).toBeNull();
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe("reorderTab preserves tab count and IDs", () => {
    it("reorder does not add or remove tabs, and active tab is unchanged", () => {
      fc.assert(
        fc.property(
          fc.array(arbOpenOp, { minLength: 2, maxLength: 15 }),
          fc.nat(),
          fc.nat(),
          (openOps, fromRaw, toRaw) => {
            useTabStore.setState({ tabs: [], activeTabId: null, _untitledCounter: 0 });

            for (const op of openOps) {
              applyOp(op);
            }

            const before = useTabStore.getState();
            if (before.tabs.length < 2) return;

            const fromIdx = fromRaw % before.tabs.length;
            const toIdx = toRaw % before.tabs.length;
            const beforeIds = new Set(before.tabs.map((t) => t.id));
            const beforeActiveId = before.activeTabId;

            useTabStore.getState().reorderTab(
              before.tabs[fromIdx].id,
              before.tabs[toIdx].id,
            );

            const after = useTabStore.getState();
            const afterIds = new Set(after.tabs.map((t) => t.id));

            // Same count
            expect(after.tabs.length).toBe(before.tabs.length);
            // Same IDs (just reordered)
            expect(afterIds).toEqual(beforeIds);
            // Active tab unchanged
            expect(after.activeTabId).toBe(beforeActiveId);
          },
        ),
        { numRuns: 100 },
      );
    });
  });
});
