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
import { latexFolding } from "./cmLatexFold";
import { latexLanguage } from "./cmLatexLanguage";
import { latexStyledText } from "./cmLatexStyledText";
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
}

export function latexSupport({ isDark, codeTheme }: LatexSupportOptions): Extension {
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
  ];
}
