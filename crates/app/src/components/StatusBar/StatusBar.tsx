import { useMemo } from "react";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useEditorStore } from "../../stores/editorStore";

/** At the bottom of the window: the segment on the left, the open note on the right. */
export function StatusBar() {
  const info = useWorkspaceStore((s) => s.info);
  const isDirty = useEditorStore((s) => s.isDirty);
  const activeNote = useEditorStore((s) => s.activeNote);
  const editedBody = useEditorStore((s) => s.editedBody);

  const body = editedBody ?? activeNote?.body ?? "";
  const wordCount = useMemo(() => body.split(/\s+/).filter(Boolean).length, [body]);

  if (!info) return null;

  return (
    <footer className="status-bar">
      <span>{info.node_count} notes · {info.edge_count} links</span>
      {activeNote && (
        <>
          <span className="status-bar-path" title={activeNote.path}>
            {activeNote.path}
            {isDirty && <span className="dirty-indicator"> (unsaved)</span>}
          </span>
          <span>{wordCount} {wordCount === 1 ? "word" : "words"}</span>
        </>
      )}
    </footer>
  );
}
