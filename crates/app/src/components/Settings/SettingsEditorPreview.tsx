import { useEffect, useRef } from "react";
import { EditorView, lineNumbers } from "@codemirror/view";
import { EditorState, type Extension } from "@codemirror/state";
import { useUIStore, THEME_BASE } from "../../stores/uiStore";
import {
  darkEditorTheme,
  markdownDecorationExtensions,
  markdownLanguageExtensions,
  patchCMScaleDetection,
} from "../Editor/cmMarkdownDisplay";

export const PREVIEW_SAMPLE = `# Smoking and lung cancer

Doll and Hill's **1950 case-control study** found that *heavy smokers* were far more likely to develop the disease [!source Doll & Hill, 1950].

- Cohort studies followed -> dose-response
    - British Doctors Study [!example 40,701 doctors]
        - Relative risk => causal argument
- Industry pushed back with *doubt* [!attention contested]

1. Risk grows with dose [!math RR ≈ 10]

\`\`\`python
risk = base * dose ** 0.8
\`\`\`
`;

/**
 * A read-only note rendered with the editor's own display extensions
 * (cmMarkdownDisplay.ts), so Editor and Formatting changes show as they will
 * in a real note. Bold weight, tints, arrow color and citation styles are CSS
 * set on <html> and apply without rebuilding; the rest rebuilds the view on
 * the same dependencies as MarkdownEditor.
 */
export function SettingsEditorPreview() {
  const containerRef = useRef<HTMLDivElement>(null);
  const uiZoomRef = useRef(1);
  const editorTheme = useUIStore((s) => s.editorTheme);
  const effectiveEditorTheme = useUIStore((s) => s.effectiveEditorTheme);
  const editorFontFamily = useUIStore((s) => s.editorFontFamily);
  const editorFontSize = useUIStore((s) => s.editorFontSize);
  const uiZoom = useUIStore((s) => s.uiZoom);
  const showLineNumbers = useUIStore((s) => s.showLineNumbers);
  const lineWrapping = useUIStore((s) => s.lineWrapping);
  const bulletStyle = useUIStore((s) => s.bulletStyle);
  const arrowLigatures = useUIStore((s) => s.arrowLigatures);
  const arrowEnabledTypes = useUIStore((s) => s.arrowEnabledTypes);
  const codeTheme = useUIStore((s) => s.codeTheme);

  uiZoomRef.current = uiZoom;

  useEffect(() => {
    if (!containerRef.current) return;
    const isDark = THEME_BASE[effectiveEditorTheme] === "dark";
    const extensions: Extension[] = [
      ...(lineWrapping ? [EditorView.lineWrapping] : []),
      ...(showLineNumbers ? [lineNumbers()] : []),
      ...markdownLanguageExtensions({ isDark, codeTheme }),
      ...markdownDecorationExtensions({
        font: { family: editorFontFamily, sizePx: editorFontSize * uiZoom },
        bulletStyle,
        arrowLigatures,
        arrowEnabledTypes,
      }),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      ...(isDark ? [darkEditorTheme] : []),
    ];
    const view = new EditorView({
      state: EditorState.create({ doc: PREVIEW_SAMPLE, extensions }),
      parent: containerRef.current,
    });
    if (uiZoom !== 1) patchCMScaleDetection(view.dom, uiZoomRef);
    return () => view.destroy();
  }, [effectiveEditorTheme, editorFontFamily, editorFontSize, uiZoom, showLineNumbers, lineWrapping, bulletStyle, arrowLigatures, arrowEnabledTypes, codeTheme]);

  // Same rule as the editor panel in AppLayout: a panel theme override puts
  // data-theme on the panel, so the preview shows the editor's colors.
  const themeAttr = editorTheme !== "inherit" ? { "data-theme": effectiveEditorTheme } : {};

  return (
    <aside className="settings-preview" aria-label="Live preview" {...themeAttr}>
      <div className="settings-preview-header">
        <span className="settings-preview-dot" aria-hidden="true" />
        Live preview
      </div>
      <div className="editor-body settings-preview-body" ref={containerRef} />
    </aside>
  );
}
