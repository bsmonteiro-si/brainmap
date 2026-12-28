import { create } from "zustand";
import type { NoteDetail, PlainFileDetail } from "../api/types";
import { getAPI } from "../api/bridge";
import { useNavigationStore } from "./navigationStore";
import { useTabStore, type TabState, type ScrollAnchor } from "./tabStore";
import { log } from "../utils/logger";
import { formatMarkdownTables } from "../components/Editor/tableFormatter";
import { isPlainFileTooLargeError, extractPlainFileErrorMessage } from "../api/errors";
import { showAppToast } from "./undoStore";
import { settleEditorBuffer } from "./unsavedWork";

/** The scroll position of a file opened at its start. Not imported from
 * tabStore, which store tests mock. */
const TOP_SCROLL: ScrollAnchor = { pos: 0, offset: 0 };

export type EditableFrontmatter = Pick<NoteDetail, 'title' | 'note_type' | 'tags' | 'status' | 'source' | 'summary' | 'extra'>;

type FmSnapshot = Partial<EditableFrontmatter> | null;
const MAX_FM_UNDO = 50;
const FM_GROUP_MS = 300;

interface EditorState {
  activeNote: NoteDetail | null;
  activePlainFile: PlainFileDetail | null;
  isUntitledTab: boolean;
  /** Id of the untitled tab the buffer belongs to. Only meaningful while
   * `isUntitledTab` is true. */
  untitledTabId: string | null;
  isLoading: boolean;
  isDirty: boolean;
  conflictState: "none" | "external-change";
  editedBody: string | null;
  editedFrontmatter: Partial<EditableFrontmatter> | null;
  savingInProgress: boolean;
  fmUndoStack: FmSnapshot[];
  fmRedoStack: FmSnapshot[];
  _lastFmField: string | null;
  _lastFmTime: number;
  viewMode: "edit" | "preview" | "raw";
  rawContent: string | null;
  _rawDirty: boolean;
  scroll: ScrollAnchor;
  cursorPos: number;
  /** User-facing message when the current plain-file tab cannot be loaded
   * (e.g., file exceeds the size cap). Null when the file loaded normally. */
  plainFileError: string | null;
  /** Path the `plainFileError` was recorded for. The EditorPanel renders the
   * placeholder only when this matches the active tab id, so closing or
   * switching away from the erroring tab does not flash the placeholder
   * against an unrelated neighbor tab. */
  plainFileErrorPath: string | null;

  openNote: (path: string) => Promise<void>;
  openPlainFile: (path: string) => Promise<void>;
  /** Resolves to the new tab's id, or null when the tab could not be opened
   * because another load is in flight. */
  openUntitledTab: () => Promise<string | null>;
  activateUntitledTab: (id: string) => Promise<void>;
  refreshActiveNote: () => Promise<void>;
  updateContent: (body: string) => void;
  updateRawContent: (content: string) => void;
  updateFrontmatter: (changes: Partial<EditableFrontmatter>) => void;
  undoFrontmatter: () => void;
  redoFrontmatter: () => void;
  /** Resolves to false when the file could not be written: the edits exist
   * only in the buffer, so do not drop it. The user is told the reason;
   * with `background`, not again for a while if the reason is the same. */
  saveNote: (opts?: { background?: boolean }) => Promise<boolean>;
  markExternalChange: () => void;
  resolveConflict: (action: "keep-mine" | "accept-theirs") => Promise<void>;
  setViewMode: (mode: "edit" | "preview" | "raw") => void;
  clearForCustomTab: () => Promise<void>;
  clear: () => void;
}

/**
 * Id of the tab whose state the editor buffer holds, or null when it holds
 * none (custom viewer tabs, nothing open).
 *
 * This is derived from the fields `saveNote` writes to, never from
 * `tabStore.activeTabId`. The active tab changes before the editor is swapped
 * (closing a tab activates its neighbor first), so keying editor state on
 * `activeTabId` hands one tab's buffer to another tab, and the next save
 * writes it to the wrong file.
 */
function editorTabId(): string | null {
  const editor = useEditorStore.getState();
  if (editor.activeNote) return editor.activeNote.path;
  if (editor.activePlainFile) return editor.activePlainFile.path;
  return editor.isUntitledTab ? editor.untitledTabId : null;
}

/** Mirror editor state into the tab that owns the buffer. A no-op when that
 * tab has been closed. */
function patchEditorTab(partial: Partial<TabState>) {
  const id = editorTabId();
  if (id) useTabStore.getState().updateTabState(id, partial);
}

/**
 * Generation of the editor buffer. Every operation that replaces the buffer
 * takes a new one with `beginBufferSwap()`. An async step that finds a newer
 * generation after an `await` was overtaken (the user opened something else,
 * or the editor was cleared) and must not touch the editor: applying its
 * result would mix two files in one buffer.
 */
let bufferGeneration = 0;

function beginBufferSwap(): number {
  bufferGeneration += 1;
  return bufferGeneration;
}

function wasOvertaken(generation: number): boolean {
  return generation !== bufferGeneration;
}

/** For code that replaces the editor buffer with `setState` (segment restore):
 * makes any load still in flight drop its result. */
export function invalidatePendingEditorLoads() {
  bufferGeneration += 1;
}

/** The fields that say which file or untitled tab the buffer belongs to. */
const NO_OWNER = {
  activeNote: null,
  activePlainFile: null,
  isUntitledTab: false,
  untitledTabId: null as string | null,
};

/** Id of the tab whose buffer the editor holds; see `editorTabId`. */
export function currentEditorTabId(): string | null {
  return editorTabId();
}

/** Reads the scroll offset and cursor of the editor view that showed a tab. */
type EditorViewportReader = () => { scroll: ScrollAnchor; cursorPos: number };

let viewport: { ownerId: string; read: EditorViewportReader } | null = null;

/**
 * Registers the reader for the editor view that shows tab `ownerId`. The view
 * scrolls without telling the store, so the store reads the view when it
 * snapshots the buffer. The reader stays registered after its view unmounts,
 * and must then return the view's last position: a custom viewer tab can
 * replace the view before the buffer is snapshotted.
 */
export function registerEditorViewport(ownerId: string, read: EditorViewportReader) {
  viewport = { ownerId, read };
}

/** Copy the editor view's scroll offset and cursor into the store, when that
 * view showed the buffer's own tab, so a snapshot carries where the user was. */
export function syncEditorViewport() {
  if (!viewport || viewport.ownerId !== editorTabId()) return;
  const { scroll, cursorPos } = viewport.read();
  useEditorStore.setState({ scroll, cursorPos });
}

/** Snapshot current editor state into the tab that owns the buffer. */
function snapshotToOwnTab() {
  syncEditorViewport();
  const editor = useEditorStore.getState();
  patchEditorTab({
    editedBody: editor.editedBody,
    editedFrontmatter: editor.editedFrontmatter,
    rawEdits: editor._rawDirty ? editor.rawContent : null,
    isDirty: editor.isDirty,
    conflictState: editor.conflictState,
    fmUndoStack: editor.fmUndoStack,
    fmRedoStack: editor.fmRedoStack,
    viewMode: editor.viewMode,
    scroll: editor.scroll,
    cursorPos: editor.cursorPos,
  });
}

const NO_EDITS = {
  isDirty: false,
  editedBody: null,
  editedFrontmatter: null,
  rawContent: null,
  _rawDirty: false,
};

const CLEAN_EDITOR_STATE = {
  isDirty: false,
  conflictState: "none" as const,
  editedBody: null,
  editedFrontmatter: null,
  activePlainFile: null,
  activeNote: null,
  isUntitledTab: false,
  untitledTabId: null as string | null,
  fmUndoStack: [] as FmSnapshot[],
  fmRedoStack: [] as FmSnapshot[],
  _lastFmField: null,
  _lastFmTime: 0,
  viewMode: "edit" as const,
  rawContent: null,
  _rawDirty: false,
  scroll: TOP_SCROLL,
  cursorPos: 0,
  plainFileError: null as string | null,
  plainFileErrorPath: null as string | null,
};

/** Shared handler for `api.readPlainFile` rejections. Routes `PLAIN_FILE_TOO_LARGE`
 * errors to user-visible `plainFileError` state; falls back to logging for other errors.
 * Always resets `isLoading`. Clears stale `activeNote`/`activePlainFile` on oversize
 * so the placeholder can render (the guard in `EditorPanel` requires both to be null).
 */
function handlePlainFileReadError(
  set: (partial: Partial<EditorState>) => void,
  path: string,
  error: unknown,
): void {
  if (isPlainFileTooLargeError(error)) {
    log.warn("stores::editor", "plain file too large", { path, error: String(error) });
    set({
      activeNote: null,
      activePlainFile: null,
      isUntitledTab: false,
      plainFileError: extractPlainFileErrorMessage(error),
      plainFileErrorPath: path,
      isLoading: false,
    });
  } else {
    log.error("stores::editor", "failed to open plain file", { path, error: String(error) });
    set({ isLoading: false });
  }
}

/** While a segment replaces another, the backend resolves paths against the new
 * one and the buffer still holds a file of the old one. A save or an open in
 * between would use the wrong file, so both are refused. */
let segmentSwapInProgress = false;

export function isSegmentSwapInProgress(): boolean {
  return segmentSwapInProgress;
}

let lastViewRequest = 0;

export function setSegmentSwapInProgress(inProgress: boolean): void {
  // A load still running would bring a file of the other segment.
  if (inProgress) invalidatePendingEditorLoads();
  segmentSwapInProgress = inProgress;
}

const savesInFlight = new Set<Promise<boolean>>();

/** `savingInProgress` is not enough: opening another file resets it. */
export function hasSavesInFlight(): boolean {
  return savesInFlight.size > 0;
}

function trackSave(save: Promise<boolean>): Promise<boolean> {
  savesInFlight.add(save);
  void save.finally(() => savesInFlight.delete(save));
  return save;
}

const SAVE_FAILURE_TOAST_MS = 10_000;
const SAVE_FAILURE_REPEAT_MS = 60_000;
let lastReportedSaveFailure: { message: string; at: number } | null = null;

/** Auto-save retries every few seconds while the buffer is dirty, so a
 * `background` failure with the same reason is shown once a minute. */
function reportSaveFailure(path: string, error: unknown, background: boolean): void {
  const message = `${path.split("/").pop() ?? path} was not saved: ${String(error)}`;
  const last = lastReportedSaveFailure;
  if (background && last?.message === message && Date.now() - last.at < SAVE_FAILURE_REPEAT_MS) return;
  lastReportedSaveFailure = { message, at: Date.now() };
  showAppToast(message, { durationMs: SAVE_FAILURE_TOAST_MS });
}

export const useEditorStore = create<EditorState>((set, get) => ({
  activeNote: null,
  activePlainFile: null,
  isUntitledTab: false,
  untitledTabId: null,
  isLoading: false,
  isDirty: false,
  conflictState: "none",
  editedBody: null,
  editedFrontmatter: null,
  savingInProgress: false,
  fmUndoStack: [],
  fmRedoStack: [],
  _lastFmField: null,
  _lastFmTime: 0,
  viewMode: "edit",
  rawContent: null,
  _rawDirty: false,
  scroll: TOP_SCROLL,
  cursorPos: 0,
  plainFileError: null,
  plainFileErrorPath: null,

  openNote: async (path: string) => {
    const { activeNote, isLoading } = get();
    const tabStore = useTabStore.getState();

    // Already viewing this note in this tab — no-op
    if (activeNote?.path === path && tabStore.activeTabId === path) return;

    // Guard against concurrent tab switches
    if (isLoading || segmentSwapInProgress) return;
    const generation = beginBufferSwap();

    // 1. Snapshot current tab state before anything changes
    snapshotToOwnTab();

    // 2. Auto-save if dirty (skip for untitled buffers — they have no backing file)
    const { isDirty, savingInProgress, editedFrontmatter } = get();
    if (isDirty && !get().isUntitledTab) {
      const titleInvalid = editedFrontmatter?.title !== undefined &&
        editedFrontmatter.title.trim() === "";
      if (!savingInProgress && !titleInvalid) {
        await get().saveNote();
        if (wasOvertaken(generation)) return;
      }
    }

    // 3. Check if tab already exists (restore from it)
    const existingTab = tabStore.getTab(path);
    if (existingTab) {
      // Activate existing tab and restore its state
      tabStore.activateTab(path);
      set({ isLoading: true });
      try {
        const api = await getAPI();
        const note = await api.readNote(path);
        if (wasOvertaken(generation)) return;
        const rawEdits = existingTab.viewMode === "raw" ? existingTab.rawEdits ?? null : null;
        set({
          ...NO_OWNER,
          activeNote: note,
          isLoading: false,
          editedBody: existingTab.editedBody,
          editedFrontmatter: existingTab.editedFrontmatter,
          isDirty: existingTab.isDirty,
          conflictState: existingTab.conflictState,
          fmUndoStack: existingTab.fmUndoStack,
          fmRedoStack: existingTab.fmRedoStack,
          _lastFmField: null,
          _lastFmTime: 0,
          viewMode: existingTab.viewMode,
          rawContent: rawEdits,
          _rawDirty: rawEdits !== null,
          scroll: existingTab.scroll,
          cursorPos: existingTab.cursorPos,
          plainFileError: null,
          plainFileErrorPath: null,
        });
        useNavigationStore.getState().push(path);
        // Re-fetch raw content if tab was in raw mode. The note body is already
        // loaded via `readNote`, so on raw-fetch failure we fall back to edit
        // mode and warn — no user-visible placeholder because `activeNote` is
        // populated and the note content remains displayable.
        if (existingTab.viewMode === "raw" && rawEdits === null) {
          api.readPlainFile(path).then(file => {
            if (get().viewMode === "raw" && get().activeNote?.path === path) {
              set({ rawContent: file.body });
            }
          }).catch(e => {
            if (isPlainFileTooLargeError(e)) {
              log.warn("stores::editor", "raw content too large on tab restore", { path, error: String(e) });
            } else {
              log.error("stores::editor", "failed to fetch raw content on tab restore", { path, error: String(e) });
            }
            useTabStore.getState().updateTabState(path, { viewMode: "edit" });
            if (get().activeNote?.path !== path) return;
            set({ viewMode: "edit", rawContent: null });
          });
        }
      } catch {
        if (wasOvertaken(generation)) return;
        set({ isLoading: false });
        // File may lack frontmatter — fall back to plain file view
        await get().openPlainFile(path);
      }
      return;
    }

    // 4. New tab — fetch note and create tab
    set({ ...CLEAN_EDITOR_STATE, isLoading: true, savingInProgress: false });
    try {
      const api = await getAPI();
      const note = await api.readNote(path);
      if (wasOvertaken(generation)) return;
      tabStore.openTab(path, "note", note.title, note.note_type);
      // A fresh tab starts clean. Anything written to the buffer while the
      // read was in flight belongs to no file and must not be adopted.
      set({ ...NO_OWNER, activeNote: note, isLoading: false, ...NO_EDITS });
      useNavigationStore.getState().push(path);
    } catch {
      if (wasOvertaken(generation)) return;
      set({ isLoading: false });
      // File may lack frontmatter — fall back to plain file view
      await get().openPlainFile(path);
    }
  },

  openPlainFile: async (path: string) => {
    const { activePlainFile, isLoading } = get();
    const tabStore = useTabStore.getState();

    if (activePlainFile?.path === path && tabStore.activeTabId === path) return;

    // Guard against concurrent tab switches
    if (isLoading || segmentSwapInProgress) return;
    const generation = beginBufferSwap();

    // 1. Snapshot current tab state
    snapshotToOwnTab();

    // 2. Auto-save if dirty (skip for untitled buffers)
    const { isDirty, savingInProgress } = get();
    if (isDirty && !savingInProgress && !get().isUntitledTab) {
      await get().saveNote();
      if (wasOvertaken(generation)) return;
    }

    // 3. Check for existing tab
    const existingTab = tabStore.getTab(path);
    if (existingTab) {
      tabStore.activateTab(path);
      // Clear any stale oversize-error state so a same-tab re-open does not
      // flash the prior error while the new read is in flight.
      set({ isLoading: true, plainFileError: null, plainFileErrorPath: null });
      try {
        const api = await getAPI();
        const file = await api.readPlainFile(path);
        if (wasOvertaken(generation)) return;
        set({
          ...NO_OWNER,
          activePlainFile: file,
          isLoading: false,
          editedBody: existingTab.editedBody,
          editedFrontmatter: null,
          isDirty: existingTab.isDirty,
          conflictState: existingTab.conflictState,
          fmUndoStack: [],
          fmRedoStack: [],
          _lastFmField: null,
          _lastFmTime: 0,
          viewMode: existingTab.viewMode,
          rawContent: existingTab.viewMode === "raw" ? (existingTab.rawEdits ?? existingTab.editedBody ?? file.body) : null,
          _rawDirty: existingTab.viewMode === "raw" && (existingTab.rawEdits ?? null) !== null,
          scroll: existingTab.scroll,
          cursorPos: existingTab.cursorPos,
          plainFileError: null,
          plainFileErrorPath: null,
        });
        useNavigationStore.getState().push(path);
      } catch (e) {
        if (wasOvertaken(generation)) return;
        handlePlainFileReadError(set, path, e);
      }
      return;
    }

    // 4. New tab
    set({ ...CLEAN_EDITOR_STATE, isLoading: true, savingInProgress: false });
    try {
      const api = await getAPI();
      const file = await api.readPlainFile(path);
      if (wasOvertaken(generation)) return;
      const fileName = path.split("/").pop() ?? path;
      tabStore.openTab(path, "plain-file", fileName, null);
      set({ ...NO_OWNER, activePlainFile: file, isLoading: false, ...NO_EDITS });
      useNavigationStore.getState().push(path);
    } catch (e) {
      if (wasOvertaken(generation)) return;
      // Still open the tab so the placeholder has a home, even on oversize.
      if (isPlainFileTooLargeError(e)) {
        const fileName = path.split("/").pop() ?? path;
        tabStore.openTab(path, "plain-file", fileName, null);
        useNavigationStore.getState().push(path);
      }
      handlePlainFileReadError(set, path, e);
    }
  },

  openUntitledTab: async () => {
    const { isLoading } = get();
    if (isLoading || segmentSwapInProgress) return null;
    const generation = beginBufferSwap();

    // 1. Snapshot current tab state
    snapshotToOwnTab();

    // 2. Auto-save if dirty (skip for untitled buffers)
    const tabStore = useTabStore.getState();
    const { isDirty, savingInProgress } = get();
    if (isDirty && !savingInProgress && !get().isUntitledTab) {
      await get().saveNote();
      if (wasOvertaken(generation)) return null;
    }

    // 3. Create untitled tab
    const id = tabStore.createUntitledTab();

    // 4. Set editor state — no activeNote/activePlainFile, just a blank editor
    set({
      ...CLEAN_EDITOR_STATE,
      isUntitledTab: true,
      untitledTabId: id,
      isLoading: false,
      savingInProgress: false,
      viewMode: "edit",
    });

    // Do NOT push to navigationStore — untitled tabs are ephemeral
    return id;
  },

  activateUntitledTab: async (id: string) => {
    const { isLoading } = get();
    if (isLoading || segmentSwapInProgress) return;

    const tabStore = useTabStore.getState();
    // Already showing this untitled tab. The active tab id alone is not enough:
    // after a tab close it already names this tab while the buffer is still
    // the closed tab's.
    if (tabStore.activeTabId === id && get().isUntitledTab && get().untitledTabId === id) return;

    const tab = tabStore.getTab(id);
    if (!tab || tab.kind !== "untitled") return;
    const generation = beginBufferSwap();

    // 1. Snapshot current tab state
    snapshotToOwnTab();

    // 2. Auto-save if dirty (skip for untitled buffers)
    const { isDirty, savingInProgress } = get();
    if (isDirty && !savingInProgress && !get().isUntitledTab) {
      await get().saveNote();
      if (wasOvertaken(generation)) return;
    }

    // 3. Activate and restore
    tabStore.activateTab(id);
    set({
      ...CLEAN_EDITOR_STATE,
      isUntitledTab: true,
      untitledTabId: id,
      editedBody: tab.editedBody,
      isDirty: tab.isDirty,
      viewMode: tab.viewMode,
      rawContent: tab.viewMode === "raw" ? (tab.editedBody ?? "") : null,
      _rawDirty: false,
      scroll: tab.scroll,
      cursorPos: tab.cursorPos,
      isLoading: false,
      savingInProgress: false,
      plainFileError: null,
      plainFileErrorPath: null,
    });
  },

  refreshActiveNote: async () => {
    const { activeNote, activePlainFile } = get();
    if (activeNote) {
      try {
        const api = await getAPI();
        const note = await api.readNote(activeNote.path);
        if (get().activeNote?.path !== activeNote.path) return;
        set({ activeNote: note });
      } catch (e) {
        log.error("stores::editor", "failed to refresh note", { error: String(e) });
      }
    } else if (activePlainFile) {
      try {
        const api = await getAPI();
        const file = await api.readPlainFile(activePlainFile.path);
        if (get().activePlainFile?.path !== activePlainFile.path) return;
        set({ activePlainFile: file });
      } catch (e) {
        if (get().activePlainFile?.path !== activePlainFile.path) return;
        if (isPlainFileTooLargeError(e)) {
          log.warn("stores::editor", "plain file too large on refresh", { path: activePlainFile.path, error: String(e) });
          set({
            activePlainFile: null,
            plainFileError: extractPlainFileErrorMessage(e),
            plainFileErrorPath: activePlainFile.path,
          });
        } else {
          log.error("stores::editor", "failed to refresh plain file", { error: String(e) });
        }
      }
    }
  },

  updateContent: (body: string) => {
    // No owner means no file or untitled tab to hold the edit (a load is in
    // flight, or a custom viewer is active). Dropping it keeps the next loaded
    // file from adopting it.
    if (editorTabId() === null) return;
    set({ editedBody: body, isDirty: true });
    patchEditorTab({ isDirty: true, editedBody: body });
  },

  updateRawContent: (content: string) => {
    if (editorTabId() === null) return;
    if (get().isUntitledTab) {
      // Its raw text is its body, and there is no file to save it to.
      set({ rawContent: content, editedBody: content, isDirty: true });
      patchEditorTab({ isDirty: true, editedBody: content });
      return;
    }
    set({ rawContent: content, isDirty: true, _rawDirty: true });
    patchEditorTab({ isDirty: true });
  },

  updateFrontmatter: (changes: Partial<EditableFrontmatter>) => {
    if (editorTabId() === null) return;
    const { editedFrontmatter, fmUndoStack, _lastFmField, _lastFmTime } = get();
    const current = editedFrontmatter ?? {};
    const keys = Object.keys(changes);
    const fieldKey = keys.length === 1 ? keys[0] : keys.sort().join(",");
    const now = Date.now();

    const shouldGroup = fieldKey === _lastFmField && (now - _lastFmTime) < FM_GROUP_MS;

    let newStack = fmUndoStack;
    if (!shouldGroup) {
      newStack = [...fmUndoStack, editedFrontmatter];
      if (newStack.length > MAX_FM_UNDO) newStack = newStack.slice(newStack.length - MAX_FM_UNDO);
    }

    const newFm = { ...current, ...changes };
    set({
      editedFrontmatter: newFm,
      isDirty: true,
      fmUndoStack: newStack,
      fmRedoStack: [],
      _lastFmField: fieldKey,
      _lastFmTime: now,
    });
    patchEditorTab({ isDirty: true, editedFrontmatter: newFm, fmUndoStack: newStack, fmRedoStack: [] });
  },

  undoFrontmatter: () => {
    const { fmUndoStack, editedFrontmatter, fmRedoStack, editedBody } = get();
    if (fmUndoStack.length === 0) return;
    const prev = fmUndoStack[fmUndoStack.length - 1];
    const newUndoStack = fmUndoStack.slice(0, -1);
    const newRedoStack = [...fmRedoStack, editedFrontmatter];
    const isDirty = prev !== null || editedBody !== null;
    set({
      editedFrontmatter: prev,
      fmUndoStack: newUndoStack,
      fmRedoStack: newRedoStack,
      isDirty,
      _lastFmField: null,
      _lastFmTime: 0,
    });
    patchEditorTab({
      isDirty, editedFrontmatter: prev, fmUndoStack: newUndoStack, fmRedoStack: newRedoStack,
    });
  },

  redoFrontmatter: () => {
    const { fmRedoStack, editedFrontmatter, fmUndoStack, editedBody } = get();
    if (fmRedoStack.length === 0) return;
    const next = fmRedoStack[fmRedoStack.length - 1];
    const newRedoStack = fmRedoStack.slice(0, -1);
    const newUndoStack = [...fmUndoStack, editedFrontmatter];
    const isDirty = next !== null || editedBody !== null;
    set({
      editedFrontmatter: next,
      fmUndoStack: newUndoStack,
      fmRedoStack: newRedoStack,
      isDirty,
      _lastFmField: null,
      _lastFmTime: 0,
    });
    patchEditorTab({
      isDirty, editedFrontmatter: next, fmUndoStack: newUndoStack, fmRedoStack: newRedoStack,
    });
  },

  saveNote: (opts) => trackSave((async () => {
    if (segmentSwapInProgress) return false;
    const { activeNote, activePlainFile, editedBody, editedFrontmatter, isDirty, _rawDirty, rawContent } = get();
    if (!isDirty) return true;

    // Raw mode save path — write full file content then re-parse
    if (activeNote && _rawDirty && rawContent !== null) {
      const savingRaw = rawContent;
      try {
        set({ savingInProgress: true });
        const api = await getAPI();
        await api.writeRawNote(activeNote.path, savingRaw);
        lastReportedSaveFailure = null;
        const refreshed = await api.readNote(activeNote.path);

        // Backend emits topology event for node updates via write_raw_note

        const current = get();
        if (current.activeNote?.path !== activeNote.path) {
          // The editor moved to another file while the save was in flight.
          set({ savingInProgress: false });
          const stash = useTabStore.getState().getTab(activeNote.path);
          const typedMore = stash?.rawEdits != null && stash.rawEdits !== savingRaw;
          useTabStore.getState().updateTabState(activeNote.path, {
            title: refreshed.title, noteType: refreshed.note_type,
            ...(typedMore ? {} : { isDirty: false, editedBody: null, editedFrontmatter: null, rawEdits: null }),
          });
          return true;
        }
        const stillDirty = current.rawContent !== savingRaw;
        set({
          activeNote: refreshed,
          isDirty: stillDirty,
          _rawDirty: stillDirty,
          editedBody: null,
          editedFrontmatter: null,
          rawContent: stillDirty ? current.rawContent : savingRaw,
          conflictState: "none",
          savingInProgress: false,
        });
        useTabStore.getState().updateTabState(activeNote.path, {
          isDirty: stillDirty, editedBody: null, editedFrontmatter: null, conflictState: "none",
          rawEdits: stillDirty ? current.rawContent : null,
          title: refreshed.title, noteType: refreshed.note_type,
        });
      } catch (e) {
        log.error("stores::editor", "failed to save raw note", { path: activeNote.path, error: String(e) });
        set({ savingInProgress: false });
        reportSaveFailure(activeNote.path, e, opts?.background ?? false);
        return false;
      }
      return true;
    }

    // Plain file save path. `activeNote` wins when both are set, the same
    // precedence `editorTabId()` uses, so the write target and the tab that
    // receives the buffer's state cannot disagree.
    if (!activeNote && activePlainFile) {
      const { viewMode: vm, rawContent: rc, _rawDirty: rd } = get();
      const bodyToSave = (vm === "raw" && rd && rc !== null) ? rc : editedBody;
      if (activePlainFile.binary || bodyToSave === null) return true;
      const savingBody = bodyToSave;
      try {
        set({ savingInProgress: true });
        const api = await getAPI();
        await api.writePlainFile(activePlainFile.path, savingBody);
        lastReportedSaveFailure = null;

        const current = get();
        if (current.activePlainFile?.path !== activePlainFile.path) {
          // The editor moved to another file while the save was in flight.
          // Settle the saved file's own tab and leave the editor alone.
          set({ savingInProgress: false });
          const stash = useTabStore.getState().getTab(activePlainFile.path);
          const settled = (text: string | null | undefined) => text == null || text === savingBody;
          if (stash && settled(stash.editedBody) && settled(stash.rawEdits)) {
            useTabStore.getState().updateTabState(activePlainFile.path, { isDirty: false, editedBody: null, rawEdits: null });
          }
          return true;
        }
        const wasRawSave = current.viewMode === "raw" && current._rawDirty;
        const newBody = current.editedBody === savingBody ? null : current.editedBody;
        const typedRawMore = wasRawSave && current.rawContent !== savingBody;
        const newRawDirty = wasRawSave ? typedRawMore : current._rawDirty;
        const newIsDirty = newBody !== null || newRawDirty;
        set({
          activePlainFile: { ...activePlainFile, body: savingBody },
          isDirty: newIsDirty,
          editedBody: newBody,
          rawContent: wasRawSave && !typedRawMore ? savingBody : current.rawContent,
          _rawDirty: newRawDirty,
          conflictState: "none",
          savingInProgress: false,
        });
        useTabStore.getState().updateTabState(activePlainFile.path, {
          isDirty: newIsDirty, editedBody: newBody, conflictState: "none",
          rawEdits: typedRawMore ? current.rawContent : null,
        });
      } catch (e) {
        log.error("stores::editor", "failed to save plain file", { path: activePlainFile.path, error: String(e) });
        set({ savingInProgress: false });
        reportSaveFailure(activePlainFile.path, e, opts?.background ?? false);
        return false;
      }
      return true;
    }

    // BrainMap note save path
    if (!activeNote) return true;
    if (editedBody === null && editedFrontmatter === null) return true;

    if (editedFrontmatter?.title !== undefined && editedFrontmatter.title.trim() === "") {
      reportSaveFailure(activeNote.path, "the title is empty", opts?.background ?? false);
      return false;
    }

    // Auto-format tables in body before save; track original for post-save comparison
    const originalBody = editedBody;
    const savingBody = editedBody !== null ? formatMarkdownTables(editedBody) : null;
    const savingFrontmatter = editedFrontmatter;

    try {
      set({ savingInProgress: true });
      const api = await getAPI();

      const params: Record<string, unknown> = { path: activeNote.path };
      if (savingBody !== null) params.body = savingBody;
      if (savingFrontmatter) {
        if (savingFrontmatter.title !== undefined) params.title = savingFrontmatter.title;
        if (savingFrontmatter.note_type !== undefined) params.note_type = savingFrontmatter.note_type;
        if (savingFrontmatter.tags !== undefined) params.tags = savingFrontmatter.tags;
        if (savingFrontmatter.status !== undefined) params.status = savingFrontmatter.status;
        if (savingFrontmatter.source !== undefined) params.source = savingFrontmatter.source;
        if (savingFrontmatter.summary !== undefined) params.summary = savingFrontmatter.summary;
        if (savingFrontmatter.extra !== undefined) params.extra = savingFrontmatter.extra;
      }

      await api.updateNote(params as Parameters<typeof api.updateNote>[0]);
      lastReportedSaveFailure = null;

      const refreshed = await api.readNote(activeNote.path);

      // Backend emits topology event for node updates via update_node

      const current = get();
      if (current.activeNote?.path !== activeNote.path) {
        // The editor moved to another file while the save was in flight.
        // Applying the result here would put this note's content under the
        // other file's tab. Settle the saved note's own tab instead.
        set({ savingInProgress: false });
        const stash = useTabStore.getState().getTab(activeNote.path);
        const stashSaved = stash !== undefined &&
          (stash.editedBody === null || stash.editedBody === originalBody) &&
          (stash.editedFrontmatter === null || stash.editedFrontmatter === savingFrontmatter);
        useTabStore.getState().updateTabState(activeNote.path, {
          title: refreshed.title,
          noteType: refreshed.note_type,
          ...(stashSaved ? { isDirty: false, editedBody: null, editedFrontmatter: null } : {}),
        });
        return true;
      }
      // Compare against originalBody (pre-format), not savingBody (formatted).
      // If user hasn't typed more during save, clear editedBody so the
      // refreshed activeNote.body (formatted version) is displayed.
      const newBody = current.editedBody === originalBody ? null : current.editedBody;
      const newFm = current.editedFrontmatter === savingFrontmatter ? null : current.editedFrontmatter;
      const newIsDirty = newBody !== null || newFm !== null;

      set({
        activeNote: refreshed,
        isDirty: newIsDirty,
        editedBody: newBody,
        editedFrontmatter: newFm,
        conflictState: "none",
        savingInProgress: false,
      });

      useTabStore.getState().updateTabState(activeNote.path, {
        isDirty: newIsDirty,
        editedBody: newBody,
        editedFrontmatter: newFm,
        conflictState: "none",
        title: refreshed.title,
        noteType: refreshed.note_type,
      });
    } catch (e) {
      log.error("stores::editor", "failed to save note", { path: activeNote.path, error: String(e) });
      set({ savingInProgress: false });
      reportSaveFailure(activeNote.path, e, opts?.background ?? false);
      return false;
    }
    return true;
  })()),

  markExternalChange: async () => {
    const { isDirty, activeNote, activePlainFile, savingInProgress } = get();
    if (savingInProgress) return;

    if (isDirty) {
      set({ conflictState: "external-change" });
      patchEditorTab({ conflictState: "external-change" });
    } else if (activeNote) {
      try {
        const api = await getAPI();
        const note = await api.readNote(activeNote.path);
        // Stale guard: the editor may hold another file by now, or the user
        // may have started typing, in which case this is a conflict.
        if (get().activeNote?.path !== activeNote.path) return;
        if (get().isDirty) {
          set({ conflictState: "external-change" });
          patchEditorTab({ conflictState: "external-change" });
          return;
        }
        set({ activeNote: note, conflictState: "none" });
        // Also refresh raw content if in raw mode
        if (get().viewMode === "raw") {
          const file = await api.readPlainFile(activeNote.path);
          if (get().viewMode === "raw" && get().activeNote?.path === activeNote.path) {
            set({ rawContent: file.body });
          }
        }
      } catch (e) {
        log.error("stores::editor", "failed to reload note", { error: String(e) });
      }
    } else if (activePlainFile) {
      try {
        const api = await getAPI();
        const file = await api.readPlainFile(activePlainFile.path);
        if (get().activePlainFile?.path !== activePlainFile.path) return;
        if (get().isDirty) {
          set({ conflictState: "external-change" });
          patchEditorTab({ conflictState: "external-change" });
          return;
        }
        set({ activePlainFile: file, conflictState: "none" });
      } catch (e) {
        if (get().activePlainFile?.path !== activePlainFile.path) return;
        if (isPlainFileTooLargeError(e)) {
          log.warn("stores::editor", "plain file grew past cap during external change", { path: activePlainFile.path, error: String(e) });
          set({
            activePlainFile: null,
            conflictState: "none",
            plainFileError: extractPlainFileErrorMessage(e),
            plainFileErrorPath: activePlainFile.path,
          });
        } else {
          log.error("stores::editor", "failed to reload plain file", { error: String(e) });
        }
      }
    }
  },

  resolveConflict: async (action: "keep-mine" | "accept-theirs") => {
    if (action === "accept-theirs") {
      const { activeNote, activePlainFile } = get();
      set({ isDirty: false, editedBody: null, editedFrontmatter: null, conflictState: "none", rawContent: null, _rawDirty: false, fmUndoStack: [], fmRedoStack: [], _lastFmField: null, _lastFmTime: 0 });
      patchEditorTab({ isDirty: false, editedBody: null, editedFrontmatter: null, conflictState: "none", fmUndoStack: [], fmRedoStack: [] });
      try {
        const api = await getAPI();
        if (activeNote) {
          const note = await api.readNote(activeNote.path);
          if (get().activeNote?.path !== activeNote.path) return;
          set({ activeNote: note });
          // Refresh raw content if in raw mode
          if (get().viewMode === "raw") {
            const file = await api.readPlainFile(activeNote.path);
            if (get().viewMode === "raw" && get().activeNote?.path === activeNote.path) {
              set({ rawContent: file.body });
            }
          }
        } else if (activePlainFile) {
          const file = await api.readPlainFile(activePlainFile.path);
          if (get().activePlainFile?.path !== activePlainFile.path) return;
          set({ activePlainFile: file });
        }
      } catch (e) {
        const failedOn = activeNote?.path ?? activePlainFile?.path ?? null;
        if (failedOn !== (get().activeNote?.path ?? get().activePlainFile?.path ?? null)) return;
        if (isPlainFileTooLargeError(e)) {
          // Only the activePlainFile branch can reach this with a placeholder-
          // renderable state; the activeNote raw-refresh branch keeps the note
          // visible and just warns.
          const failedPath = activePlainFile?.path ?? activeNote?.path ?? "";
          log.warn("stores::editor", "plain file too large on accept-theirs", { path: failedPath, error: String(e) });
          if (activePlainFile) {
            set({
              activePlainFile: null,
              plainFileError: extractPlainFileErrorMessage(e),
              plainFileErrorPath: activePlainFile.path,
            });
          }
        } else {
          log.error("stores::editor", "failed to accept external changes", { error: String(e) });
          // Re-mark as dirty since we couldn't load the external version
          set({ isDirty: true, conflictState: "external-change" });
          patchEditorTab({ isDirty: true, conflictState: "external-change" });
        }
      }
    } else {
      set({ conflictState: "none" });
      patchEditorTab({ conflictState: "none" });
    }
  },

  setViewMode: (mode: "edit" | "preview" | "raw") => {
    // A newer click replaces one that is still waiting for a save.
    const request = ++lastViewRequest;
    const prev = get().viewMode;
    const { isDirty, _rawDirty } = get();
    if (mode === prev || segmentSwapInProgress) return;

    // After an awaited save, switch only if the editor still holds the buffer
    // the mode change was requested for.
    const requestedFor = editorTabId();
    const switchIfSameBuffer = () => {
      if (request !== lastViewRequest || segmentSwapInProgress) return;
      if (editorTabId() === requestedFor) doSwitch();
    };
    let doSwitch: () => void;

    if (mode === "raw") {
      // Switching TO raw: save body/fm edits first, then fetch raw
      doSwitch = () => {
        set({ viewMode: "raw", rawContent: null, _rawDirty: false });
        patchEditorTab({ viewMode: "raw" });
        const note = get().activeNote;
        const plainFile = get().activePlainFile;
        if (note) {
          getAPI().then(api => api.readPlainFile(note.path)).then(file => {
            if (get().viewMode === "raw" && get().activeNote?.path === note.path) {
              set({ rawContent: file.body });
            }
          }).catch(e => {
            if (isPlainFileTooLargeError(e)) {
              log.warn("stores::editor", "raw content too large on setViewMode", { path: note.path, error: String(e) });
            } else {
              log.error("stores::editor", "failed to fetch raw content", { error: String(e) });
            }
            if (get().activeNote?.path !== note.path) return;
            set({ viewMode: "edit", rawContent: null });
            patchEditorTab({ viewMode: "edit" });
          });
        } else if (plainFile) {
          // Plain file: body IS the raw content, no fetch needed
          set({ rawContent: get().editedBody ?? plainFile.body });
        } else {
          // Untitled tab: in-memory content is the raw content
          set({ rawContent: get().editedBody ?? "" });
        }
      };
      if (isDirty && !_rawDirty) {
        // Raw mode shows what is on disk, without edits that were not saved.
        settleEditorBuffer().then((settled) => { if (settled) switchIfSameBuffer(); });
      } else {
        doSwitch();
      }
    } else {
      // Switching FROM raw (or edit↔preview): save raw edits first if needed
      doSwitch = () => {
        set({ viewMode: mode, rawContent: null, _rawDirty: false });
        patchEditorTab({ viewMode: mode });
      };
      if (isDirty && _rawDirty && prev === "raw") {
        // Leaving raw mode drops `rawContent`, the only copy of unsaved edits.
        settleEditorBuffer().then((settled) => { if (settled) switchIfSameBuffer(); });
      } else {
        doSwitch();
      }
    }
  },

  clearForCustomTab: async () => {
    if (segmentSwapInProgress) return;
    const generation = beginBufferSwap();

    // 1. Snapshot current tab state
    snapshotToOwnTab();

    // 2. Auto-save if dirty (skip for untitled buffers)
    const { isDirty, savingInProgress } = get();
    if (isDirty && !savingInProgress && !get().isUntitledTab) {
      await get().saveNote();
      if (wasOvertaken(generation)) return;
    }

    // 3. Clear editor state. Custom viewer (PDF, Excalidraw, etc.) manages its own state.
    set({
      ...NO_OWNER,
      isLoading: false,
      editedBody: null,
      editedFrontmatter: null,
      isDirty: false,
      conflictState: "none",
      rawContent: null,
      _rawDirty: false,
      plainFileError: null,
      plainFileErrorPath: null,
    });
  },

  clear: () => {
    beginBufferSwap();
    viewport = null;
    set({
      ...NO_OWNER,
      isLoading: false,
      isDirty: false,
      conflictState: "none",
      editedBody: null,
      editedFrontmatter: null,
      savingInProgress: false,
      fmUndoStack: [],
      fmRedoStack: [],
      _lastFmField: null,
      _lastFmTime: 0,
      viewMode: "edit",
      rawContent: null,
      _rawDirty: false,
      scroll: TOP_SCROLL,
      cursorPos: 0,
      plainFileError: null,
      plainFileErrorPath: null,
    });
  },
}));
