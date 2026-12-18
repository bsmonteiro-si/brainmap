// Size rule for the Settings modal. The side-by-side live preview needs about
// 980 CSS px: sidebar 200 + content padding 2 × 28 + cards 380 + gap 24 +
// preview 320. Below that the preview stacks above the cards (container query
// in App.css). See docs/06-architecture.md § Settings modal.

export interface Size {
  width: number;
  height: number;
}

const PREFERRED: Size = { width: 1080, height: 720 };
const MINIMUM: Size = { width: 760, height: 480 };
/** Share of the viewport the modal may cover. */
const MAX_SHARE = 0.94;

export interface SizeBounds {
  min: Size;
  max: Size;
  preferred: Size;
}

/**
 * Bounds for a viewport given in CSS px. UI zoom is applied on <html>, so the
 * caller divides window.innerWidth/innerHeight by the zoom first.
 */
export function settingsSizeBounds(viewport: Size): SizeBounds {
  const max = { width: Math.floor(viewport.width * MAX_SHARE), height: Math.floor(viewport.height * MAX_SHARE) };
  const min = { width: Math.min(MINIMUM.width, max.width), height: Math.min(MINIMUM.height, max.height) };
  const preferred = { width: Math.min(PREFERRED.width, max.width), height: Math.min(PREFERRED.height, max.height) };
  return { min, max, preferred };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * The size to draw the modal at. A missing size, or one below the minimum
 * (such as the 640 px default of the old modal), gives the preferred size;
 * any other stored size is clamped into the viewport's bounds. The stored
 * value itself is only rewritten when the user resizes.
 */
export function resolveSettingsSize(stored: Size | null | undefined, viewport: Size): Size {
  const { min, max, preferred } = settingsSizeBounds(viewport);
  if (!stored || stored.width < MINIMUM.width || stored.height < MINIMUM.height) return preferred;
  return { width: clamp(stored.width, min.width, max.width), height: clamp(stored.height, min.height, max.height) };
}

/** Clamp a size the user is dragging to into the viewport's bounds. */
export function clampSettingsSize(size: Size, viewport: Size): Size {
  const { min, max } = settingsSizeBounds(viewport);
  return { width: clamp(size.width, min.width, max.width), height: clamp(size.height, min.height, max.height) };
}
