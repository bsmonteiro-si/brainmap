import type { Extension } from "@codemirror/state";
import { GutterMarker, gutter } from "@codemirror/view";
import { buildTexPdf } from "../../utils/texBuild";
import { latexDocOf } from "./cmLatexState";

class BuildMarker extends GutterMarker {
  constructor(private readonly path: string) {
    super();
  }

  eq(other: BuildMarker): boolean {
    return other.path === this.path;
  }

  toDOM(): Node {
    const marker = document.createElement("span");
    marker.className = "cm-latex-build-marker";
    marker.setAttribute("role", "button");
    marker.setAttribute("aria-label", "Build PDF");
    marker.title = "Build PDF";
    // U+FE0E asks for the text glyph, which takes the CSS color; the emoji form does not.
    marker.textContent = "\u25B6\uFE0E";
    // On the marker itself, not on the gutter: the press must hit the icon.
    marker.addEventListener("mousedown", (event) => {
      // The main button only. Ctrl+click is the context menu on macOS.
      if (event.button !== 0 || event.ctrlKey) return;
      event.preventDefault();
      void buildTexPdf(this.path);
    });
    return marker;
  }
}

/**
 * A build marker on the `\begin{document}` line, as IntelliJ shows a run icon
 * on the line a program starts at. A file without that line (a section file)
 * has no marker and the gutter takes no room.
 */
export function latexBuildGutter(path: string): Extension {
  const marker = new BuildMarker(path);
  return gutter({
    class: "cm-latex-build-gutter",
    lineMarker(view, line) {
      const begin = latexDocOf(view.state).beginDocument;
      return begin !== null && begin.from >= line.from && begin.from <= line.to ? marker : null;
    },
    lineMarkerChange: (update) => update.docChanged,
  });
}
