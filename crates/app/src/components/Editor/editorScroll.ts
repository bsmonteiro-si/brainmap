import type { EditorView } from "@codemirror/view";
import { TOP_SCROLL, type ScrollAnchor } from "../../stores/tabStore";
import { registerEditorViewport, currentEditorTabId } from "../../stores/editorStore";

/** Where `view` is scrolled, as CodeMirror's `scrollSnapshot()` records it:
 * the line block at the top of the view and its top relative to `scrollTop`. */
export function readScrollAnchor(view: EditorView): ScrollAnchor {
  const scrollTop = view.scrollDOM.scrollTop;
  const block = view.lineBlockAtHeight(scrollTop);
  return { pos: block.from, offset: block.top - scrollTop };
}

/** Per view: whether it has scrolled since it was created, and the last
 * position it reported. */
const tracked = new WeakMap<EditorView, { scrolled: boolean; last: ScrollAnchor }>();

/**
 * Scroll a newly created `view` to `anchor` and start tracking its position
 * for `scrollAnchorOf`. The scroll is written in the view's first measure,
 * when its height map is in place, with the arithmetic CodeMirror uses to
 * restore a scroll snapshot.
 */
export function restoreScrollAnchor(view: EditorView, anchor: ScrollAnchor) {
  const state = { scrolled: false, last: anchor };
  tracked.set(view, state);
  view.scrollDOM.addEventListener("scroll", () => {
    if (!view.dom.isConnected) return;
    state.scrolled = true;
    state.last = readScrollAnchor(view);
  }, { passive: true });

  if (anchor.pos === 0 && anchor.offset === 0) return;
  const pos = Math.min(anchor.pos, view.state.doc.length);
  view.requestMeasure({
    read: (v) => v.lineBlockAt(pos).top - anchor.offset,
    write: (scrollTop, v) => {
      v.scrollDOM.scrollTop = scrollTop;
    },
  });
}

/**
 * Where `view` is scrolled. Until the view first scrolls, this is the position
 * it is being restored to, since the restore lands a frame later. A destroyed
 * view reports its last position, because a detached element's `scrollTop`
 * reads 0.
 */
export function scrollAnchorOf(view: EditorView): ScrollAnchor {
  const state = tracked.get(view);
  if (!state) return view.dom.isConnected ? readScrollAnchor(view) : TOP_SCROLL;
  return state.scrolled && view.dom.isConnected ? readScrollAnchor(view) : state.last;
}

/** Register `view` as the view that shows the editor buffer's tab, so a tab
 * switch saves where the user was in it (see `registerEditorViewport`). */
export function trackEditorViewport(view: EditorView) {
  const ownerId = currentEditorTabId();
  if (!ownerId) return;
  registerEditorViewport(ownerId, () => ({
    scroll: scrollAnchorOf(view),
    cursorPos: view.state.selection.main.head,
  }));
}
