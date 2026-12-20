import { ChevronsDown, ChevronsUp } from "lucide-react";
import { useUIStore } from "../../stores/uiStore";

/**
 * Hides or shows the title area of an editor hero (title, meta row and, for
 * notes, Edit Metadata); the controls row it sits in stays. Used by every hero
 * that has a controls row: notes, plain files, untitled tabs (EditorPanel) and
 * PDFs (PdfViewer). See docs/10-ux-improvements.md § Collapsible title area.
 */
export function EditorHeaderToggle() {
  const collapsed = useUIStore((s) => s.editorHeaderCollapsed);
  const toggle = useUIStore((s) => s.toggleEditorHeader);
  const label = collapsed ? "Show title" : "Hide title";
  return (
    <button type="button" className="editor-header-toggle" onClick={toggle} title={label} aria-label={label}>
      {collapsed ? <ChevronsDown size={14} aria-hidden="true" /> : <ChevronsUp size={14} aria-hidden="true" />}
    </button>
  );
}
