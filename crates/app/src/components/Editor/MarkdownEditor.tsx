import { useRef, useEffect } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, redo, indentWithTab } from "@codemirror/commands";
import { forceParsing, indentUnit } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { useUIStore, THEME_BASE } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { linkNavigation } from "./cmLinkNavigation";
import { findReplace, findReplaceKeymap } from "./cmFindReplace";
import { formattingKeymap } from "./cmFormatting";
import { editorContextMenu } from "./cmContextMenu";
import { findTableRange, formatTableInView } from "./cmMarkdownDecorations";
import { darkEditorTheme, markdownDecorationExtensions, markdownLanguageExtensions, patchCMScaleDetection } from "./cmMarkdownDisplay";
import { listNestingKeymap } from "./cmListNesting";
import { smartPaste } from "./cmSmartPaste";
import { createSlashAutocompletion } from "./cmSlashCommands";
import { headingFoldService } from "./cmHeadingFold";
import { mermaidDecorations, clearMermaidCache } from "./cmMermaidDecorations";
import { imageDecorations, clearImageCache } from "./cmImageDecorations";
import { latexSupport } from "./cmLatex";
import { isLatexSource, isTexFile } from "../../utils/fileExtensions";
import { useGraphStore } from "../../stores/graphStore";
import { TOP_SCROLL, type ScrollAnchor } from "../../stores/tabStore";
import { restoreScrollAnchor, scrollAnchorOf } from "./editorScroll";
import { contentSync, normalizeLineEndings, syncContent } from "./contentSync";

/** How long opening a markdown file may block on parsing it. The rest of a
 * longer file is parsed in the background. */
const OPEN_PARSE_MS = 100;

interface Props {
  notePath: string;
  content: string;
  onChange: (content: string) => void;
  onViewReady?: (view: EditorView | null) => void;
  restoreScroll?: ScrollAnchor;
  restoreCursorPos?: number;
  readOnly?: boolean;
  raw?: boolean;
}

export function MarkdownEditor({ notePath, content, onChange, onViewReady, restoreScroll, restoreCursorPos, readOnly, raw }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const contentRef = useRef(content);
  const uiZoomRef = useRef(1);
  const effectiveTheme = useUIStore((s) => s.effectiveEditorTheme);
  const editorFontFamily = useUIStore((s) => s.editorFontFamily);
  const editorFontSize = useUIStore((s) => s.editorFontSize);
  const uiZoom = useUIStore((s) => s.uiZoom);
  const showLineNumbers = useUIStore((s) => s.showLineNumbers);
  const lineWrapping = useUIStore((s) => s.lineWrapping);
  const spellCheck = useUIStore((s) => s.spellCheck);
  const editorIndentSize = useUIStore((s) => s.editorIndentSize);
  const bulletStyle = useUIStore((s) => s.bulletStyle);
  const arrowLigatures = useUIStore((s) => s.arrowLigatures);
  const arrowEnabledTypes = useUIStore((s) => s.arrowEnabledTypes);
  const codeTheme = useUIStore((s) => s.codeTheme);
  const wsRoot = useWorkspaceStore((s) => s.info?.root);
  /** Position of the view the last effect run destroyed. A settings change
   * (theme, font, zoom, ...) recreates the view for the same file, which then
   * keeps the user's current position instead of the one it was opened at. */
  const carryRef = useRef<{ fileKey: string; scroll: ScrollAnchor; cursorPos: number } | null>(null);

  // Keep refs up-to-date
  onChangeRef.current = onChange;
  contentRef.current = content;
  uiZoomRef.current = uiZoom;

  // Create/recreate editor when note changes, theme changes, or zoom changes
  useEffect(() => {
    if (!containerRef.current) return;

    const isDark = THEME_BASE[effectiveTheme] === "dark";
    const extensions = [
      ...(lineWrapping ? [EditorView.lineWrapping] : []),
      ...(showLineNumbers ? [lineNumbers()] : []),
      ...(spellCheck ? [EditorView.contentAttributes.of({ spellcheck: "true" })] : []),
      EditorView.contentAttributes.of({ autocorrect: "off", autocapitalize: "off" }),
      indentUnit.of(" ".repeat(editorIndentSize)),
    ];

    if (!raw) {
      clearMermaidCache();
      clearImageCache();
      extensions.push(
        ...markdownLanguageExtensions({ isDark, codeTheme }),
        linkNavigation(notePath),
        // Text is laid out at the zoomed size; uiZoom recreates the editor.
        ...markdownDecorationExtensions({
          font: { family: editorFontFamily, sizePx: editorFontSize * uiZoom },
          bulletStyle,
          arrowLigatures,
          arrowEnabledTypes,
        }),
        headingFoldService(),
        mermaidDecorations(isDark),
        imageDecorations(notePath),
      );
      if (wsRoot) {
        extensions.push(editorContextMenu(wsRoot.replace(/\/$/, "") + "/" + notePath, findTableRange, formatTableInView));
      }
    }

    if (raw && isLatexSource(notePath)) {
      // Its own language data and key bindings come with it; nothing else here
      // changes for LaTeX. Do not add values that change over time to its
      // options: each one recreates the editor and drops fold state.
      extensions.push(latexSupport({
        isDark,
        codeTheme,
        path: notePath,
        document: isTexFile(notePath),
        readOnly: readOnly ?? false,
        workspaceFiles: () => useGraphStore.getState().workspaceFiles,
      }));
    }

    if (readOnly) {
      extensions.push(EditorState.readOnly.of(true));
      extensions.push(EditorView.editable.of(false));
    } else {
      extensions.push(
        history(),
        keymap.of([
          ...(raw ? [] : formattingKeymap),
          { key: "Mod-y", run: redo, preventDefault: true },
          ...closeBracketsKeymap,
          ...findReplaceKeymap,
          ...(raw ? [] : listNestingKeymap),
          indentWithTab,
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorState.languageData.of(() => [{ closeBrackets: { brackets: ["(", "[", "{", "`"] } }]),
        closeBrackets(),
        findReplace(),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.transactions.every((tr) => !tr.docChanged || tr.annotation(contentSync))) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      );
      if (!raw) {
        extensions.push(createSlashAutocompletion(), smartPaste());
      }
    }

    if (isDark) {
      extensions.push(darkEditorTheme);
    }

    // Cursor to restore: the destroyed view's when this run recreates the same
    // file's view, otherwise the tab state's; the scroll position follows the
    // same rule below. The workspace root is in the key because a segment
    // switch can show the same relative path.
    const fileKey = `${wsRoot ?? ""}::${notePath}`;
    const carried = carryRef.current?.fileKey === fileKey ? carryRef.current : null;
    carryRef.current = null;
    const doc = normalizeLineEndings(contentRef.current);
    const cursorPos = carried?.cursorPos ?? restoreCursorPos ?? 0;

    // The cursor is part of the initial state, not a later transaction, which
    // would count as the user moving it (see markdownDecoField).
    const state = EditorState.create({
      doc,
      selection: { anchor: cursorPos <= doc.length ? cursorPos : 0 },
      extensions,
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });

    viewRef.current = view;

    // Patch scale detection so CM accounts for CSS zoom on documentElement
    if (uiZoom !== 1) {
      patchCMScaleDetection(view.dom, uiZoomRef);
    }

    // A new state has only its first 3000 characters parsed, and the rest
    // follows about half a second later in WKWebView. Tables would show raw
    // until then, and the scroll position would be restored over them.
    if (!raw) forceParsing(view, view.state.doc.length, OPEN_PARSE_MS);

    restoreScrollAnchor(view, carried?.scroll ?? restoreScroll ?? TOP_SCROLL);
    onViewReady?.(view);

    return () => {
      carryRef.current = { fileKey, scroll: scrollAnchorOf(view), cursorPos: view.state.selection.main.head };
      view.destroy();
      viewRef.current = null;
      onViewReady?.(null);
    };
  }, [notePath, effectiveTheme, uiZoom, editorFontFamily, editorFontSize, readOnly, raw, wsRoot, showLineNumbers, lineWrapping, spellCheck, editorIndentSize, bulletStyle, arrowLigatures, arrowEnabledTypes, codeTheme]);

  // Sync external content changes (e.g., after save or conflict resolution)
  // without recreating the editor
  useEffect(() => {
    const view = viewRef.current;
    if (view) syncContent(view, content);
  }, [content]);

  return <div ref={containerRef} style={{ height: "100%" }} />;
}
