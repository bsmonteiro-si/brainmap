// Keep in sync with handlers.rs::handle_resolve_image_path
export const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico", ".bmp"];

// Keep in sync with handlers.rs::handle_resolve_video_path
export const VIDEO_EXTS = [".mp4", ".webm", ".mov", ".avi", ".mkv", ".ogv"];

/** Files whose unsaved edits change the result of a LaTeX build. */
export const TEX_SOURCE_EXTS = [".tex", ".bib", ".sty", ".cls"];

/** Keep in sync with handlers.rs::has_tex_extension: case-insensitive, and a
 * file named just `.tex` has no extension. */
export function isTexFile(path: string): boolean {
  return /[^/]\.tex$/i.test(path);
}

/** Characters "Build PDF" refuses in a root file name. Keep in sync with
 * tex_build.rs::UNSUPPORTED_NAME_CHARS. */
export const TEX_UNSUPPORTED_NAME_CHARS = ["`", "$", "%", "~", '"', "\\"];

/** LaTeX sources the editor highlights: documents, packages and classes. */
export function isLatexSource(path: string): boolean {
  return /[^/]\.(tex|sty|cls)$/i.test(path);
}
