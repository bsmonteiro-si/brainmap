import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export interface SettingsKeyContext {
  /** The dialog element, for keeping Tab inside it. */
  dialog: HTMLElement | null;
  query: string;
  clearQuery: () => void;
  focusSearch: () => void;
  close: () => void;
}

function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input[type=text], input[type=search], input:not([type]), textarea") !== null;
}

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, a[href], [tabindex]:not([tabindex='-1'])";

/** Wrap Tab and Shift+Tab around the dialog's first and last focusable elements. */
function trapTab(e: ReactKeyboardEvent, dialog: HTMLElement | null): void {
  if (!dialog) return;
  const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === dialog)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Key handling for the Settings dialog, attached as its onKeyDown. Tab and
 * Shift+Tab wrap inside the dialog, so focus never reaches the app behind it.
 *
 * Window and document keydown listeners behind the modal (canvas Space/v/h/?,
 * file tree, graph, tab bar, App's file-operation undo) must not react to keys
 * pressed in the modal, so every key without ⌘/Ctrl stops here. Keys with
 * ⌘/Ctrl still bubble, so global shortcuts (zoom, save, tabs) keep working,
 * except ⌘F (search the settings) and undo/redo inside a text field (the
 * field's own undo, not App's file-operation undo).
 */
export function handleSettingsKeyDown(e: ReactKeyboardEvent, ctx: SettingsKeyContext): void {
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();

  if (e.key === "Tab") {
    e.stopPropagation();
    trapTab(e, ctx.dialog);
    return;
  }
  // Escape that cancels an accent or IME composition belongs to the field.
  // WebKit sends the key that ends a composition with isComposing false and keyCode 229.
  if (e.key === "Escape" && (e.nativeEvent?.isComposing || e.nativeEvent?.keyCode === 229)) {
    e.stopPropagation();
    return;
  }
  if (e.key === "Escape") {
    e.stopPropagation();
    e.preventDefault();
    if (ctx.query) ctx.clearQuery();
    else ctx.close();
    return;
  }
  if (mod && key === "f") {
    e.stopPropagation();
    e.preventDefault();
    ctx.focusSearch();
    return;
  }
  if (mod && (key === "z" || key === "y")) {
    if (isTextField(e.target)) e.stopPropagation();
    return;
  }
  if (!mod) e.stopPropagation();
}
