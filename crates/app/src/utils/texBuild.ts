import { getAPI } from "../api/bridge";
import { splitTaggedError, TEX_BUILD_IN_PROGRESS_TAG } from "../api/errors";
import { useEditorStore } from "../stores/editorStore";
import { useTexBuildStore } from "../stores/texBuildStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { showAppToast } from "../stores/undoStore";
import { TEX_SOURCE_EXTS } from "./fileExtensions";
import { log } from "./logger";

const FAILURE_TOAST_MS = 10_000;
const MAX_TOAST_CHARS = 400;

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function showFailure(text: string): void {
  const clipped = text.length > MAX_TOAST_CHARS ? `${text.slice(0, MAX_TOAST_CHARS)}…` : text;
  showAppToast(clipped, { durationMs: FAILURE_TOAST_MS });
}

/** The dirty LaTeX source the editor buffer holds, if any. `activeNote` owns
 * the buffer when both it and `activePlainFile` are set. */
function dirtyTexSourceInEditor(): { path: string; savedBody: string } | null {
  const { activeNote, activePlainFile, isDirty } = useEditorStore.getState();
  if (activeNote || !activePlainFile || !isDirty) return null;
  const path = activePlainFile.path.toLowerCase();
  if (!TEX_SOURCE_EXTS.some((ext) => path.endsWith(ext))) return null;
  return { path: activePlainFile.path, savedBody: activePlainFile.body };
}

/** Saves the editor buffer when it holds an unsaved LaTeX source. Returns the
 * path it failed to save, or null. Other dirty tabs are left alone. */
async function saveTexSourceInEditor(): Promise<string | null> {
  const before = dirtyTexSourceInEditor();
  if (before === null) return null;
  await useEditorStore.getState().saveNote();
  // `saveNote` logs a failed write and returns normally. A write that went
  // through replaces the file's saved body; one that failed leaves it as it
  // was. Staying dirty alone proves nothing: the user may have typed again.
  const after = dirtyTexSourceInEditor();
  const failed = after !== null && after.path === before.path && after.savedBody === before.savedBody;
  return failed ? before.path : null;
}

async function saveBuildAndOpen(relPath: string): Promise<void> {
  const name = fileName(relPath);
  // Read before the first await: the active workspace can change during the
  // save, and `relPath` belongs to the one the menu was opened in.
  const workspaceRoot = useWorkspaceStore.getState().info?.root;

  const unsaved = await saveTexSourceInEditor();
  if (unsaved !== null) {
    log.error("tex::build", "build cancelled, source could not be saved", { path: unsaved });
    showFailure(`Build cancelled: could not save ${fileName(unsaved)}`);
    return;
  }

  const api = await getAPI();
  let result;
  useTexBuildStore.getState().begin(relPath);
  try {
    result = await api.buildTexPdf(relPath, workspaceRoot);
  } catch (e) {
    const { code, message } = splitTaggedError(e);
    if (code === TEX_BUILD_IN_PROGRESS_TAG) {
      log.info("tex::build", "build already running", { path: relPath });
      showAppToast(`Already building ${name}`);
      return;
    }
    log.error("tex::build", "build failed", { path: relPath, code, error: message });
    showFailure(`Build failed: ${message}`);
    return;
  } finally {
    useTexBuildStore.getState().end(relPath);
  }

  const pdfName = fileName(result.pdf_path);
  log.info("tex::build", "build finished", {
    path: relPath, pdf: result.pdf_path, engine: result.engine, durationMs: result.duration_ms,
  });
  try {
    await api.openInDefaultApp(result.pdf_absolute_path);
  } catch (e) {
    const { message } = splitTaggedError(e);
    log.error("tex::build", "failed to open built PDF", { path: result.pdf_absolute_path, error: message });
    showFailure(`Built ${pdfName}, but could not open it: ${message}`);
    return;
  }
  showAppToast(`Built ${pdfName} with ${result.engine} in ${(result.duration_ms / 1000).toFixed(1)} s`);
}

/**
 * "Build PDF": compiles the `.tex` file at `relPath` (or the root document it
 * belongs to) with the local LaTeX installation and opens the PDF in the
 * system's default application. The outcome is reported as a toast; while the
 * build runs, `TexBuildIndicator` shows it. Never rejects.
 */
export async function buildTexPdf(relPath: string): Promise<void> {
  try {
    await saveBuildAndOpen(relPath);
  } catch (e) {
    const { message } = splitTaggedError(e);
    log.error("tex::build", "build could not be started", { path: relPath, error: message });
    showFailure(`Build failed: ${message}`);
  }
}
