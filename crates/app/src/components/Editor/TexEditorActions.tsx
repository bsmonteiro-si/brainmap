import { useEffect, useRef, useState } from "react";
import { EditorView } from "@codemirror/view";
import { buildTexPdf } from "../../utils/texBuild";
import { latexDocOf } from "./cmLatexState";
import { latexOutline, type LatexOutlineEntry } from "./latexScan";

interface Props {
  /** Workspace-relative path of the open `.tex` file. */
  path: string;
  /** The editor showing the file, read when an action runs. */
  getView: () => EditorView | null;
}

/** Header actions of a `.tex` file: the outline of its sections and "Build PDF". */
export function TexEditorActions({ path, getView }: Props) {
  // null while the dropdown is closed. The sections are read from the editor's
  // own scan when it opens, so nothing is computed while the user types.
  const [entries, setEntries] = useState<LatexOutlineEntry[] | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const open = entries !== null;

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setEntries(null);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, [open]);

  const toggleOutline = () => {
    if (open) {
      setEntries(null);
      return;
    }
    const view = getView();
    setEntries(view ? latexOutline(latexDocOf(view.state)) : []);
  };

  const goTo = (entry: LatexOutlineEntry, index: number) => {
    setEntries(null);
    const view = getView();
    if (!view) return;
    // The list is a snapshot from when the dropdown opened; the document may
    // have changed since, so the section is looked up again.
    const current = latexOutline(latexDocOf(view.state))[index];
    const from = current && current.title === entry.title ? current.from : entry.from;
    const pos = Math.min(from, view.state.doc.length);
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "start" }) });
    view.focus();
  };

  return (
    <>
      <button className="editor-line-numbers-btn" onClick={() => void buildTexPdf(path)} title="Build PDF" type="button">
        Build PDF
      </button>
      <div className="outline-container" ref={containerRef}>
        <button
          className={`editor-line-numbers-btn${open ? " editor-line-numbers-btn--active" : ""}`}
          onClick={toggleOutline}
          title="Document outline"
          aria-label="Document outline"
          aria-expanded={open}
          type="button"
        >
          ≡
        </button>
        {entries !== null && (
          <div className="outline-dropdown">
            {entries.length === 0 ? (
              <div className="outline-empty">No sections found</div>
            ) : (
              entries.map((entry, index) => (
                <button
                  key={entry.from}
                  className="outline-item"
                  style={{ paddingLeft: `${(entry.level - 1) * 12 + 8}px` }}
                  onClick={() => goTo(entry, index)}
                  type="button"
                >
                  {entry.title || "(untitled)"}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </>
  );
}
