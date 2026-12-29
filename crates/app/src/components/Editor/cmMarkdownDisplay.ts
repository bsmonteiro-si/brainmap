import type React from "react";
import { EditorView } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { tags } from "@lezer/highlight";
import { emDashDecorations } from "./cmEmDash";
import type { ArrowType, BulletStyle } from "../../stores/uiStore";
import { buildCodeHighlight, resolveCodeTheme } from "./cmCodeHighlight";
import { calloutDecorations } from "./cmCalloutDecorations";
import { listSpacing, type EditorFont } from "./cmListSpacing";
import { markdownDecorations } from "./cmMarkdownDecorations";
import { checkboxDecorations } from "./cmCheckboxDecorations";
import { bulletDecorations } from "./cmBulletDecorations";
import { orderedListDecorations } from "./cmOrderedListDecorations";
import { arrowDecorations } from "./cmArrowDecorations";

// The display half of the markdown editor: what a note looks like, without
// anything that edits, navigates or loads files. MarkdownEditor and the live
// preview in Settings (SettingsEditorPreview) both build from these, so a new
// display extension added here shows in both.

const ACCENT = "#4a9eff";
const ACCENT_DARK = "#5aaeFF";

/** Custom dark theme that defers to CSS variables for selection colors
 *  instead of the bundled oneDark which hard-codes them. */
export const darkEditorTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--bg-primary)",
    color: "var(--text-primary)",
  },
  ".cm-content": { caretColor: "var(--accent)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--selection-bg)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "var(--selection-bg-focused)",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--accent) 5%, transparent)" },
  ".cm-gutters": {
    backgroundColor: "var(--bg-secondary)",
    color: "var(--text-muted)",
    borderRight: "1px solid var(--border-color)",
  },
  ".cm-activeLineGutter": { backgroundColor: "var(--bg-tertiary)" },
}, { dark: true });

export function buildMarkdownHighlight(isDark: boolean) {
  const accent = isDark ? ACCENT_DARK : ACCENT;
  return HighlightStyle.define([
    { tag: tags.heading1, fontSize: "1.5em", fontWeight: "700", color: accent },
    { tag: tags.heading2, fontSize: "1.3em", fontWeight: "600", color: accent },
    { tag: tags.heading3, fontSize: "1.15em", fontWeight: "600", color: accent },
    { tag: tags.heading4, fontSize: "1.05em", fontWeight: "600", color: accent },
    { tag: tags.emphasis, fontStyle: "italic", color: "var(--italic-color)" },
    { tag: tags.strong, fontWeight: "var(--bold-weight)", color: "var(--bold-color)" },
    { tag: tags.strikethrough, textDecoration: "line-through", color: isDark ? "#888" : "#999" },
    { tag: tags.monospace, fontFamily: "ui-monospace, 'Menlo', 'Monaco', 'Consolas', monospace", fontSize: "0.88em" },
  ]);
}

// Patch offsetWidth/offsetHeight on the CM DOM element so that CodeMirror's
// internal getScale() detects the CSS zoom factor. In WKWebView, both
// getBoundingClientRect and offsetWidth scale with ancestor CSS zoom, making
// getScale() return 1.0.  By dividing out the zoom from offsetWidth/Height,
// getScale() returns the zoom factor Z, and CM correctly adjusts mouse
// coordinates: (clientX - rect.left) / Z = correct CSS offset.
export function patchCMScaleDetection(dom: HTMLElement, zoomRef: React.RefObject<number>) {
  Object.defineProperty(dom, "offsetWidth", {
    get() {
      const rect = HTMLElement.prototype.getBoundingClientRect.call(this);
      return rect.width / (zoomRef.current ?? 1);
    },
    configurable: true,
  });
  Object.defineProperty(dom, "offsetHeight", {
    get() {
      const rect = HTMLElement.prototype.getBoundingClientRect.call(this);
      return rect.height / (zoomRef.current ?? 1);
    },
    configurable: true,
  });
}

/**
 * The markdown language and its highlighting. The markdown styles come first
 * so they take precedence for overlapping tags; the code theme colors code
 * tokens. Both must be non-fallback so CM6's getHighlighters() returns both;
 * `{ fallback: true }` on either makes it ignored when the other is present.
 */
export function markdownLanguageExtensions(opts: { isDark: boolean; codeTheme: string }): Extension[] {
  return [
    markdown({ extensions: GFM, codeLanguages: languages }),
    syntaxHighlighting(buildMarkdownHighlight(opts.isDark)),
    syntaxHighlighting(buildCodeHighlight(resolveCodeTheme(opts.codeTheme, opts.isDark))),
  ];
}

/**
 * Line and inline decorations: callouts, list spacing, tables and citations,
 * checkboxes, bullets, ordered markers, em dashes and arrow ligatures. `font.sizePx` is
 * the laid-out size (editor font size times UI zoom), see cmListSpacing.
 */
export function markdownDecorationExtensions(opts: {
  font: EditorFont;
  bulletStyle: BulletStyle;
  arrowLigatures: boolean;
  arrowEnabledTypes: ArrowType[];
}): Extension[] {
  return [
    calloutDecorations(),
    listSpacing(opts.font),
    markdownDecorations(),
    checkboxDecorations(),
    bulletDecorations(opts.bulletStyle),
    orderedListDecorations(),
    emDashDecorations(),
    ...(opts.arrowLigatures && opts.arrowEnabledTypes.length > 0
      ? [arrowDecorations(opts.arrowEnabledTypes)]
      : []),
  ];
}
