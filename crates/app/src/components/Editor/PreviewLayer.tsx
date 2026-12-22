import { useLayoutEffect, useRef } from "react";
import { MarkdownPreview } from "./MarkdownPreview";
import { useWorkspaceStore } from "../../stores/workspaceStore";

/** Preview scroll offset per workspace file, so a file's preview shows where
 * the user left it after a tab switch. The layer is remounted when a note or
 * plain file loads, and reused from one untitled tab to the next, so neither
 * the element nor TabState can hold it. */
const previewScrollByFile = new Map<string, number>();

/**
 * The Markdown preview's view layer. While hidden it keeps the content it had
 * when last shown, so typing in the editor does not re-render the preview (a
 * full markdown parse, about 100 ms on a 15 KB note). It refreshes when it is
 * shown and whenever the path changes, so it never shows another file's text.
 */
export function PreviewLayer({ active, notePath, content }: { active: boolean; notePath: string; content: string }) {
  const root = useWorkspaceStore((s) => s.info?.root ?? "");
  const layerRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef({ notePath, content });
  if (active || shownRef.current.notePath !== notePath) {
    shownRef.current = { notePath, content };
  }
  const shown = shownRef.current;
  const fileKey = `${root}::${shown.notePath}`;
  const fileKeyRef = useRef(fileKey);
  fileKeyRef.current = fileKey;
  /** The offset being restored. Images and diagrams render after the layout
   * effect, so the content may still be too short to scroll that far: the
   * offset is reapplied as the content grows, and the clamped offsets in
   * between are not recorded. */
  const pendingRef = useRef<number | null>(null);
  /** `scrollTop` right after the last restore step; a scroll that moves away
   * from it is the user's and ends the restore. */
  const appliedRef = useRef(0);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const target = previewScrollByFile.get(fileKey) ?? 0;
    const apply = () => {
      if (pendingRef.current === null) return;
      layer.scrollTop = pendingRef.current;
      appliedRef.current = layer.scrollTop;
      if (layer.scrollTop >= pendingRef.current - 1) pendingRef.current = null;
    };
    pendingRef.current = target;
    apply();

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(apply);
    if (layer.firstElementChild) observer?.observe(layer.firstElementChild);
    return () => observer?.disconnect();
  }, [fileKey]);

  return (
    <div
      ref={layerRef}
      className={`editor-view-layer${active ? " editor-view-layer--active" : ""}`}
      onScroll={(e) => {
        const scrollTop = e.currentTarget.scrollTop;
        if (pendingRef.current !== null && Math.abs(scrollTop - appliedRef.current) <= 1) return;
        pendingRef.current = null;
        previewScrollByFile.set(fileKeyRef.current, scrollTop);
      }}
    >
      <MarkdownPreview content={shown.content} notePath={shown.notePath} />
    </div>
  );
}
