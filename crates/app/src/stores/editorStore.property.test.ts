import { describe, it, expect, beforeEach, vi } from "vitest";
import fc from "fast-check";

// Mock the API bridge
const mockApi = {
  readNote: vi.fn(),
  updateNote: vi.fn(),
  readPlainFile: vi.fn(),
  writePlainFile: vi.fn(),
  writeRawNote: vi.fn(),
};

vi.mock("../api/bridge", () => ({
  getAPI: () => Promise.resolve(mockApi),
}));

// Mock logger
vi.mock("../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

// Mock tabStore
vi.mock("./tabStore", () => ({
  useTabStore: {
    getState: () => ({
      activeTabId: null,
      getTab: () => undefined,
      openTab: vi.fn(),
      activateTab: vi.fn(),
      updateTabState: vi.fn(),
      tabs: [],
    }),
  },
  isUntitledTab: (id: string) => id.startsWith("__untitled__/"),
}));

// Mock navigationStore
vi.mock("./navigationStore", () => ({
  useNavigationStore: {
    getState: () => ({
      push: vi.fn(),
    }),
  },
}));

// Mock tableFormatter (pure function, but avoid file system issues)
vi.mock("../components/Editor/tableFormatter", () => ({
  formatMarkdownTables: (s: string) => s,
}));

import { useEditorStore } from "./editorStore";
import type { NoteDetail } from "../api/types";

// ── Arbitraries ──────────────────────────────────────────────────

const arbBody = fc.string({ minLength: 1, maxLength: 100 });

const arbNoteType = fc.constantFrom(
  "concept", "question", "reference", "book-note", "argument", "evidence",
);

const arbStatus = fc.constantFrom("draft", "review", "final");

const arbTag = fc.stringMatching(/^[a-z]{1,8}$/);

const arbFmChange = fc.oneof(
  fc.record({ title: fc.string({ minLength: 1, maxLength: 30 }) }),
  fc.record({ note_type: arbNoteType }),
  fc.record({ status: arbStatus }),
  fc.record({ tags: fc.array(arbTag, { minLength: 0, maxLength: 5 }) }),
  fc.record({ source: fc.string({ minLength: 1, maxLength: 30 }) }),
  fc.record({ summary: fc.string({ minLength: 1, maxLength: 50 }) }),
);

const arbViewMode = fc.constantFrom("edit" as const, "preview" as const);

const sampleNote: NoteDetail = {
  path: "Test/Note.md",
  title: "Test Note",
  note_type: "concept",
  tags: ["test"],
  status: "draft",
  created: "2026-01-01",
  modified: "2026-01-01",
  source: null,
  summary: null,
  links: [],
  extra: {},
  body: "# Test\nOriginal body",
};

// ── Helpers ──────────────────────────────────────────────────────

function resetStore() {
  useEditorStore.getState().clear();
  vi.clearAllMocks();
}

// ── Tests ────────────────────────────────────────────────────────

describe("editorStore property-based tests", () => {
  beforeEach(resetStore);

  describe("isDirty correlates with edits", () => {
    it("updateContent with different body sets isDirty true", () => {
      fc.assert(
        fc.property(arbBody, (body) => {
          resetStore();
          useEditorStore.setState({ activeNote: sampleNote });

          useEditorStore.getState().updateContent(body);

          expect(useEditorStore.getState().isDirty).toBe(true);
          expect(useEditorStore.getState().editedBody).toBe(body);
        }),
        { numRuns: 100 },
      );
    });

    it("saveNote success clears isDirty", async () => {
      await fc.assert(
        fc.asyncProperty(arbBody, async (body) => {
          resetStore();
          const refreshed = { ...sampleNote, body, modified: "2026-03-15" };
          mockApi.updateNote.mockResolvedValue(undefined);
          mockApi.readNote.mockResolvedValue(refreshed);

          useEditorStore.setState({
            activeNote: sampleNote,
            isDirty: true,
            editedBody: body,
          });

          await useEditorStore.getState().saveNote();

          expect(useEditorStore.getState().isDirty).toBe(false);
          expect(useEditorStore.getState().savingInProgress).toBe(false);
        }),
        { numRuns: 50 },
      );
    });

    it("random edit-save cycles: edit always sets dirty, save clears savingInProgress", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.oneof(
              fc.record({ type: fc.constant("edit" as const), body: arbBody }),
              fc.record({ type: fc.constant("save" as const) }),
            ),
            { minLength: 1, maxLength: 20 },
          ),
          async (ops) => {
            resetStore();
            mockApi.updateNote.mockResolvedValue(undefined);
            mockApi.readNote.mockResolvedValue(sampleNote);

            useEditorStore.setState({ activeNote: sampleNote });

            for (const op of ops) {
              if (op.type === "edit") {
                useEditorStore.getState().updateContent((op as { type: "edit"; body: string }).body);
                expect(useEditorStore.getState().isDirty).toBe(true);
              } else {
                await useEditorStore.getState().saveNote();
                expect(useEditorStore.getState().savingInProgress).toBe(false);
              }
            }
          },
        ),
        { numRuns: 50 },
      );
    });
  });

  describe("frontmatter undo/redo stack consistency", () => {
    it("N updates then N undos restores original state", () => {
      fc.assert(
        fc.property(
          fc.array(arbFmChange, { minLength: 1, maxLength: 20 }),
          (changes) => {
            resetStore();
            useEditorStore.setState({ activeNote: sampleNote });

            // Force different field keys per update to avoid grouping
            // by inserting a time gap (reset _lastFmTime)
            for (const change of changes) {
              useEditorStore.setState({ _lastFmField: null, _lastFmTime: 0 });
              useEditorStore.getState().updateFrontmatter(change);
            }

            const stackLen = useEditorStore.getState().fmUndoStack.length;

            // Undo all
            for (let i = 0; i < stackLen; i++) {
              useEditorStore.getState().undoFrontmatter();
            }

            // Should be back to null (original state before any updates)
            expect(useEditorStore.getState().editedFrontmatter).toBeNull();
          },
        ),
        { numRuns: 100 },
      );
    });

    it("undo then redo restores last edit", () => {
      fc.assert(
        fc.property(
          fc.array(arbFmChange, { minLength: 1, maxLength: 15 }),
          (changes) => {
            resetStore();
            useEditorStore.setState({ activeNote: sampleNote });

            for (const change of changes) {
              useEditorStore.setState({ _lastFmField: null, _lastFmTime: 0 });
              useEditorStore.getState().updateFrontmatter(change);
            }

            const lastFm = useEditorStore.getState().editedFrontmatter;
            const stackLen = useEditorStore.getState().fmUndoStack.length;

            // Undo all
            for (let i = 0; i < stackLen; i++) {
              useEditorStore.getState().undoFrontmatter();
            }

            // Redo all
            for (let i = 0; i < stackLen; i++) {
              useEditorStore.getState().redoFrontmatter();
            }

            expect(useEditorStore.getState().editedFrontmatter).toEqual(lastFm);
          },
        ),
        { numRuns: 100 },
      );
    });

    it("undo stack never exceeds MAX_FM_UNDO (50)", () => {
      fc.assert(
        fc.property(
          fc.array(arbFmChange, { minLength: 51, maxLength: 80 }),
          (changes) => {
            resetStore();
            useEditorStore.setState({ activeNote: sampleNote });

            for (const change of changes) {
              useEditorStore.setState({ _lastFmField: null, _lastFmTime: 0 });
              useEditorStore.getState().updateFrontmatter(change);
            }

            expect(useEditorStore.getState().fmUndoStack.length).toBeLessThanOrEqual(50);
          },
        ),
        { numRuns: 20 },
      );
    });

    it("new edit after undo clears redo stack", () => {
      fc.assert(
        fc.property(
          fc.array(arbFmChange, { minLength: 2, maxLength: 10 }),
          fc.nat({ max: 8 }),
          arbFmChange,
          (changes, undoCountRaw, newChange) => {
            resetStore();
            useEditorStore.setState({ activeNote: sampleNote });

            for (const change of changes) {
              useEditorStore.setState({ _lastFmField: null, _lastFmTime: 0 });
              useEditorStore.getState().updateFrontmatter(change);
            }

            const stackLen = useEditorStore.getState().fmUndoStack.length;
            const undoCount = Math.min(undoCountRaw, stackLen);

            for (let i = 0; i < undoCount; i++) {
              useEditorStore.getState().undoFrontmatter();
            }

            // New edit should clear redo
            useEditorStore.setState({ _lastFmField: null, _lastFmTime: 0 });
            useEditorStore.getState().updateFrontmatter(newChange);

            expect(useEditorStore.getState().fmRedoStack).toEqual([]);
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe("clear() always resets to clean state", () => {
    it("clear after arbitrary operations produces initial state", () => {
      fc.assert(
        fc.property(
          fc.array(arbFmChange, { minLength: 0, maxLength: 10 }),
          fc.array(arbBody, { minLength: 0, maxLength: 5 }),
          fc.array(arbViewMode, { minLength: 0, maxLength: 3 }),
          (fmChanges, bodyEdits, viewModes) => {
            resetStore();
            useEditorStore.setState({ activeNote: sampleNote });

            // Apply frontmatter changes
            for (const change of fmChanges) {
              useEditorStore.setState({ _lastFmField: null, _lastFmTime: 0 });
              useEditorStore.getState().updateFrontmatter(change);
            }

            // Apply body edits
            for (const body of bodyEdits) {
              useEditorStore.getState().updateContent(body);
            }

            // Apply view mode changes (skip "raw" to avoid async)
            for (const mode of viewModes) {
              useEditorStore.getState().setViewMode(mode);
            }

            // Some undos
            if (fmChanges.length > 0) {
              useEditorStore.getState().undoFrontmatter();
            }

            // Now clear
            useEditorStore.getState().clear();

            const s = useEditorStore.getState();
            expect(s.activeNote).toBeNull();
            expect(s.activePlainFile).toBeNull();
            expect(s.isUntitledTab).toBe(false);
            expect(s.isLoading).toBe(false);
            expect(s.isDirty).toBe(false);
            expect(s.conflictState).toBe("none");
            expect(s.editedBody).toBeNull();
            expect(s.editedFrontmatter).toBeNull();
            expect(s.savingInProgress).toBe(false);
            expect(s.fmUndoStack).toEqual([]);
            expect(s.fmRedoStack).toEqual([]);
            expect(s.viewMode).toBe("edit");
            expect(s.rawContent).toBeNull();
            expect(s._rawDirty).toBe(false);
            expect(s.scroll).toEqual({ pos: 0, offset: 0 });
            expect(s.cursorPos).toBe(0);
          },
        ),
        { numRuns: 50 },
      );
    });
  });

  describe("viewMode cycles", () => {
    it("state always matches the last setViewMode call", () => {
      fc.assert(
        fc.property(
          fc.array(arbViewMode, { minLength: 1, maxLength: 20 }),
          (modes) => {
            resetStore();
            useEditorStore.setState({ activeNote: sampleNote });

            for (const mode of modes) {
              useEditorStore.getState().setViewMode(mode);
            }

            const lastMode = modes[modes.length - 1];
            expect(useEditorStore.getState().viewMode).toBe(lastMode);
          },
        ),
        { numRuns: 100 },
      );
    });
  });
});
