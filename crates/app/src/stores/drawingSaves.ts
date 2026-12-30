import { isSegmentSwapInProgress } from "./editorStore";
import { useWorkspaceStore } from "./workspaceStore";

/**
 * The canvas and Excalidraw editors keep their edits in the component and save
 * them with a delay, through a path that the backend resolves against the
 * active workspace. They register here so that a segment is left only after
 * those edits are on disk.
 */
interface OpenDrawing {
  path: string;
  /** Saves until no edit is pending. False when one could not be saved. */
  save: () => Promise<boolean>;
  /** Clears the selection. */
  deselect?: () => void;
}

const openDrawings = new Set<OpenDrawing>();
const DRAWINGS = ".canvas-container, .excalidraw-container";

/** Text typed in a card or a text element is committed when it loses focus, and
 * reaches the editor's pending edits on the next frame. */
const COMMIT_MS = 50;

async function commitTypedText(): Promise<void> {
  const focused = document.activeElement;
  const isInDrawing = focused instanceof HTMLElement && focused.closest(DRAWINGS) !== null;
  if (isInDrawing) focused.blur();
  await new Promise((r) => setTimeout(r, COMMIT_MS));
  // If the switch fails, the user goes on typing without the text focused, and
  // Backspace would delete the card or the edge that is still selected.
  if (isInDrawing) openDrawings.forEach((drawing) => drawing.deselect?.());
}

export function registerDrawing(drawing: OpenDrawing): () => void {
  openDrawings.add(drawing);
  return () => { openDrawings.delete(drawing); };
}

/** Saves the drawings on screen. Returns the paths that could not be saved. */
export async function saveOpenDrawings(): Promise<string[]> {
  if (openDrawings.size === 0) return [];
  await commitTypedText();
  const unsaved: string[] = [];
  for (const drawing of [...openDrawings]) {
    if (!(await drawing.save())) unsaved.push(drawing.path);
  }
  return [...new Set(unsaved)];
}

/** False when a relative path of the workspace at `root` would now be written
 * into another workspace. */
export function isWritable(root: string | undefined): boolean {
  return !isSegmentSwapInProgress() && useWorkspaceStore.getState().info?.root === root;
}

/**
 * Keeps the user from editing drawings during a segment switch, which saves
 * them only once. App.css blocks the pointer. Keys have to be stopped too:
 * `saveOpenDrawings` takes the focus from a text being typed, and the drawing
 * editors listen on the document, so the next Backspace would delete the card.
 * Returns the function that ends the lock.
 */
export function lockDrawings(): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    const isForDrawing = target === null || target === document.body || target.closest(DRAWINGS) !== null;
    const isTabShortcut = (e.metaKey || e.ctrlKey) && e.shiftKey;
    if (!isForDrawing || isTabShortcut) return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.body.classList.add("segment-switching");
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    document.body.classList.remove("segment-switching");
    window.removeEventListener("keydown", onKeyDown, true);
  };
}
