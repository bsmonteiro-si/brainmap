/** An open dialog acts on the segment it was opened in, so that segment must
 * stay on screen. Every dialog has `aria-modal`. */
export function isDialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}
