import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEditorStore } from "../../stores/editorStore";
import { showAppToast } from "../../stores/undoStore";
import { log } from "../../utils/logger";
import { latexDocOf } from "./cmLatexState";
import type { LatexDoc, Range } from "./latexScan";

export type LatexNavigationTarget =
  | { kind: "input"; path: string }
  | { kind: "reference"; name: string };

function holds(range: Range, pos: number): boolean {
  return pos >= range.from && pos <= range.to;
}

/** What a Cmd+click at `pos` would go to: the file of an `\input` or the label of a reference. */
export function latexNavigationTargetAt(latex: LatexDoc, pos: number): LatexNavigationTarget | null {
  const input = latex.inputs.find((i) => holds(i.range, pos));
  if (input) return { kind: "input", path: input.path };
  const ref = latex.refs.find((r) => holds(r.range, pos));
  return ref ? { kind: "reference", name: ref.name } : null;
}

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

/**
 * The workspace file an `\input{target}` in `currentPath` means, or null.
 *
 * TeX resolves the target against the directory of the root document, which is
 * the directory of the file itself or one above it, so each of those is tried,
 * nearest first, with and without `.tex` appended. When no path matches
 * exactly, letter case is ignored: the usual macOS file system does the same
 * for the build.
 */
export function resolveTexInput(currentPath: string, target: string, workspaceFiles: readonly string[]): string | null {
  const names = /\.tex$/i.test(target) ? [target] : [`${target}.tex`, target];
  const dir = currentPath.split("/").slice(0, -1);
  const candidates: string[] = [];
  for (let depth = dir.length; depth >= 0; depth--) {
    for (const name of names) {
      const candidate = normalize([...dir.slice(0, depth), name].join("/"));
      if (candidate !== currentPath) candidates.push(candidate);
    }
  }
  const exact = new Set(workspaceFiles);
  const found = candidates.find((candidate) => exact.has(candidate));
  if (found !== undefined) return found;
  const byLowerCase = new Map<string, string>();
  for (const file of workspaceFiles) if (file !== currentPath) byLowerCase.set(file.toLowerCase(), file);
  for (const candidate of candidates) {
    const file = byLowerCase.get(candidate.toLowerCase());
    if (file !== undefined) return file;
  }
  return null;
}

export interface LatexNavigationDeps {
  /** Workspace-relative path of the open file. */
  path: string;
  workspaceFiles: () => readonly string[];
}

/** Cmd+click (Ctrl+click) on an `\input` argument opens the file; on a
 * reference it moves to the label. */
export function latexNavigation(deps: LatexNavigationDeps): Extension {
  let modifierHeld = false;
  let overTarget = false;

  const targetAtCoords = (view: EditorView, x: number, y: number): LatexNavigationTarget | null => {
    const pos = view.posAtCoords({ x, y });
    return pos === null ? null : latexNavigationTargetAt(latexDocOf(view.state), pos);
  };

  const showPointer = (view: EditorView) => {
    view.dom.classList.toggle("cm-cmd-link-hover", modifierHeld && overTarget);
  };

  const follow = (view: EditorView, target: LatexNavigationTarget) => {
    if (target.kind === "reference") {
      const latex = latexDocOf(view.state);
      const label = latex.labels.find((l) => l.name === target.name) ??
        latex.optionLabels.find((l) => l.name === target.name);
      if (!label) {
        showAppToast(`No \\label{${target.name}} in this file`);
        return;
      }
      view.dispatch({
        selection: { anchor: label.range.from },
        effects: EditorView.scrollIntoView(label.range.from, { y: "center" }),
      });
      return;
    }
    const resolved = resolveTexInput(deps.path, target.path, deps.workspaceFiles());
    if (!resolved) {
      showAppToast(`File not found in the workspace: ${target.path}`);
      return;
    }
    useEditorStore.getState().openPlainFile(resolved).catch((e: unknown) => {
      log.error("editor::latex", "failed to open input file", { path: resolved, error: String(e) });
    });
  };

  return EditorView.domEventHandlers({
    click(event, view) {
      if (!(event.metaKey || event.ctrlKey)) return false;
      const target = targetAtCoords(view, event.clientX, event.clientY);
      if (!target) return false;
      event.preventDefault();
      follow(view, target);
      return true;
    },
    mousemove(event, view) {
      modifierHeld = event.metaKey || event.ctrlKey;
      overTarget = targetAtCoords(view, event.clientX, event.clientY) !== null;
      showPointer(view);
      return false;
    },
    keydown(event, view) {
      if (event.key === "Meta" || event.key === "Control") {
        modifierHeld = true;
        showPointer(view);
      }
      return false;
    },
    keyup(event, view) {
      if (event.key === "Meta" || event.key === "Control") {
        modifierHeld = false;
        showPointer(view);
      }
      return false;
    },
    mouseleave(_event, view) {
      overTarget = false;
      showPointer(view);
      return false;
    },
  });
}
