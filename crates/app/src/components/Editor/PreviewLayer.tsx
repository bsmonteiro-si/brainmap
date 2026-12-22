import { useRef } from "react";
import { MarkdownPreview } from "./MarkdownPreview";

/**
 * The Markdown preview's view layer. While hidden it keeps the content it had
 * when last shown, so typing in the editor does not re-render the preview (a
 * full markdown parse, about 100 ms on a 15 KB note). It refreshes when it is
 * shown and whenever the path changes, so it never shows another file's text.
 */
export function PreviewLayer({ active, notePath, content }: { active: boolean; notePath: string; content: string }) {
  const shownRef = useRef({ notePath, content });
  if (active || shownRef.current.notePath !== notePath) {
    shownRef.current = { notePath, content };
  }
  const shown = shownRef.current;
  return (
    <div className={`editor-view-layer${active ? " editor-view-layer--active" : ""}`}>
      <MarkdownPreview content={shown.content} notePath={shown.notePath} />
    </div>
  );
}
