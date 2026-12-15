/**
 * Content of a file made by "New LaTeX": a complete root document, so that
 * "Build PDF" works on it at once. A document with an empty body produces no
 * page and fails to build, hence the title. The file name is deliberately not
 * used as the title: pdfLaTeX fails on names outside Latin script.
 */
export const LATEX_SKELETON = `\\documentclass{article}

\\title{Untitled}
\\author{}

\\begin{document}

\\maketitle

\\end{document}
`;
