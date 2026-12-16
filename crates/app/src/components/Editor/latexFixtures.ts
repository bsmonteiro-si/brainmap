/**
 * LaTeX documents and editor options shared by the tests. Test support only:
 * nothing in the app imports this file.
 */
import type { LatexSupportOptions } from "./cmLatex";

/** Options for `latexSupport` in tests: a writable document with no workspace files. */
export const LATEX_TEST_OPTIONS: LatexSupportOptions = {
  isDark: false,
  codeTheme: "GitHub Light",
  path: "book/main.tex",
  document: true,
  readOnly: false,
  workspaceFiles: () => [],
};

/** A preamble with the kinds of low-level code real documents carry: font size
 * redefinitions under `\makeatletter`, engine conditionals, Lua code, section
 * formatting, raw URLs. None of it is an error and none of it is a section. */
export const TEMPLATE_LIKE_PREAMBLE = String.raw`% Generated document. Style lives here, not in the copies.
\documentclass[12pt,a4paper]{article}

\makeatletter
\renewcommand\normalsize{\@setfontsize\normalsize{14pt}{17pt}%
    \abovedisplayskip 12pt plus 3pt minus 7pt\belowdisplayskip\abovedisplayskip}
\renewcommand\small{\@setfontsize\small{12pt}{14pt}}
\makeatother

\usepackage{iftex}
\ifLuaTeX\else\usepackage[utf8]{inputenc}\usepackage[T1]{fontenc}\fi
\usepackage[brazil,shorthands=off]{babel}   % Portuguese babel makes " active
\usepackage{ebgaramond}
\ifLuaTeX
  \directlua{luaotfload.add_fallback("glyphfallback", {"STIXTwoMath-Regular.otf:mode=harf;", "DejaVuSerif.ttf:mode=harf;"})}
  \makeatletter
  \setmainfont{EBGaramond}[RawFeature={fallback=glyphfallback}]
  \makeatother
\fi
\usepackage{titlesec}
\titleformat{\section}{\normalfont\LARGE\bfseries}{\thesection}{1em}{}
\titleformat{\subsection}{\normalfont\Large\bfseries}{\thesubsection}{1em}{}
\titlespacing*{\section}{0pt}{2em}{1em}
\usepackage{hyperref}
\newcommand{\source}[1]{\href{https://example.org/a%20b?c=#1}{source #1}}
\newenvironment{fichamento}{\begin{quote}\itshape}{\end{quote}}
\def\thinrule#1{\rule{#1}{0.4pt}}

\begin{document}
\begin{titlepage}
  \centering {\Huge A Title \par}
  \url{https://example.org/100%25}
\end{titlepage}

\phantomsection\section*{Introduction}\label{sec:intro}
Costs R\$ 50, or 10\% less. A \verb|$HOME| path and ` + "`quoted'" + String.raw` text.

\section{Background}
See \ref{sec:intro} and \cite[p.~3]{meek1962}.
\end{document}
Notes after the end: } \end{itemize} $
`;
