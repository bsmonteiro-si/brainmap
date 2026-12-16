/**
 * LaTeX support for the raw editor: the single entry point `MarkdownEditor`
 * calls. The structure the features read is in `cmLatexState.ts`.
 * See `docs/06-architecture.md` § LaTeX editor support.
 */
import { bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { log } from "../../utils/logger";
import { buildCodeHighlight, resolveCodeTheme } from "./cmCodeHighlight";
import { latexCompletion } from "./cmLatexCompletion";
import { latexFolding } from "./cmLatexFold";
import { latexBuildGutter } from "./cmLatexGutter";
import { latexLanguage } from "./cmLatexLanguage";
import { latexLint } from "./cmLatexLint";
import { latexMathPreview } from "./cmLatexMathPreview";
import { latexNavigation } from "./cmLatexNavigation";
import { latexPairHighlight } from "./cmLatexPairHighlight";
import { latexStyledText } from "./cmLatexStyledText";
import { latexTyping } from "./cmLatexTyping";
import { LATEX_SCAN_MAX_CHARS, latexDocField } from "./cmLatexState";

/** Records that a document was over the scan limit when its editor was created. */
const scanLimitNotice = ViewPlugin.define((view) => {
  if (view.state.doc.length > LATEX_SCAN_MAX_CHARS) {
    log.info("editor::latex", "document over the scan limit, structural features are off", {
      chars: view.state.doc.length, limit: LATEX_SCAN_MAX_CHARS,
    });
  }
  return {};
});

export interface LatexSupportOptions {
  isDark: boolean;
  /** The user's code theme label; LaTeX uses the colors of markdown code blocks. */
  codeTheme: string;
  /** Workspace-relative path of the file. */
  path: string;
  /** A document (`.tex`), which gets the checks, navigation, previews, typing
   * aids and completion; packages and classes (`.sty`, `.cls`) get the reading
   * features only. */
  document: boolean;
  readOnly: boolean;
  /** The workspace's files, read when completion needs them. A getter, so
   * that the list is not a reason to recreate the editor. */
  workspaceFiles: () => readonly string[];
}

export function latexSupport(options: LatexSupportOptions): Extension {
  const { isDark, codeTheme, path, document, readOnly, workspaceFiles } = options;
  return [
    // High precedence: the language's own data (the brackets that auto-close,
    // the comment token) must win over the editor-wide language data wherever
    // this extension sits in the editor's list.
    Prec.high(latexLanguage),
    // Scopes the LaTeX rules in App.css, so folds in markdown notes keep their look.
    EditorView.editorAttributes.of({ class: "cm-latex" }),
    syntaxHighlighting(buildCodeHighlight(resolveCodeTheme(codeTheme, isDark))),
    bracketMatching(),
    latexDocField,
    scanLimitNotice,
    latexFolding(),
    latexStyledText(),
    latexPairHighlight(),
    document
      ? [latexLint(), latexNavigation({ path, workspaceFiles }), latexMathPreview(), latexBuildGutter(path)]
      : [],
    document && !readOnly ? [latexTyping(), latexCompletion({ path, workspaceFiles })] : [],
  ];
}
