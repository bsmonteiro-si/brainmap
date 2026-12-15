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
