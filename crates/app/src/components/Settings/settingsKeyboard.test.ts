import { describe, it, expect, vi } from "vitest";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { handleSettingsKeyDown, type SettingsKeyContext } from "./settingsKeyboard";

function keyEvent(key: string, opts: { meta?: boolean; shift?: boolean; composing?: boolean; target?: EventTarget } = {}) {
  const event = {
    key,
    metaKey: opts.meta ?? false,
    ctrlKey: false,
    shiftKey: opts.shift ?? false,
    nativeEvent: { isComposing: opts.composing ?? false },
    target: opts.target ?? document.body,
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
  };
  return event as typeof event & ReactKeyboardEvent;
}

function context(query = "", dialog: HTMLElement | null = null): SettingsKeyContext & { state: { query: string; open: boolean; searchFocused: boolean } } {
  const state = { query, open: true, searchFocused: false };
  return {
    state,
    dialog,
    query,
    clearQuery: () => { state.query = ""; },
    focusSearch: () => { state.searchFocused = true; },
    close: () => { state.open = false; },
  };
}

describe("handleSettingsKeyDown", () => {
  it("Escape clears a non-empty query and keeps the modal open", () => {
    const ctx = context("font");
    const e = keyEvent("Escape");
    handleSettingsKeyDown(e, ctx);
    expect(ctx.state).toMatchObject({ query: "", open: true });
    expect(e.stopPropagation).toHaveBeenCalled();
  });

  it("Escape with an empty query closes the modal", () => {
    const ctx = context("");
    handleSettingsKeyDown(keyEvent("Escape"), ctx);
    expect(ctx.state.open).toBe(false);
  });

  it("Escape that ends an IME or accent composition leaves the query and the modal alone", () => {
    const ctx = context("caf");
    handleSettingsKeyDown(keyEvent("Escape", { composing: true }), ctx);
    expect(ctx.state).toMatchObject({ query: "caf", open: true });
  });

  it("Tab and Shift+Tab wrap around inside the dialog", () => {
    const dialog = document.createElement("div");
    dialog.tabIndex = -1;
    const first = document.createElement("button");
    const last = document.createElement("button");
    dialog.append(first, last);
    document.body.appendChild(dialog);
    try {
      last.focus();
      handleSettingsKeyDown(keyEvent("Tab"), context("", dialog));
      expect(document.activeElement).toBe(first);
      handleSettingsKeyDown(keyEvent("Tab", { shift: true }), context("", dialog));
      expect(document.activeElement).toBe(last);
      dialog.focus();
      handleSettingsKeyDown(keyEvent("Tab", { shift: true }), context("", dialog));
      expect(document.activeElement).toBe(last);
    } finally {
      dialog.remove();
    }
  });

  it("⌘F focuses the search field", () => {
    const ctx = context();
    const e = keyEvent("f", { meta: true });
    handleSettingsKeyDown(e, ctx);
    expect(ctx.state.searchFocused).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it("keeps plain keys from reaching listeners behind the modal", () => {
    for (const key of [" ", "v", "h", "?", "ArrowDown"]) {
      const e = keyEvent(key);
      handleSettingsKeyDown(e, context());
      expect(e.stopPropagation).toHaveBeenCalled();
    }
  });

  it("lets ⌘ shortcuts through so global shortcuts still work", () => {
    const e = keyEvent("s", { meta: true });
    handleSettingsKeyDown(e, context());
    expect(e.stopPropagation).not.toHaveBeenCalled();
  });

  it("keeps ⌘Z in a text field for the field, not the file-operation undo", () => {
    const input = document.createElement("input");
    input.type = "search";
    document.body.appendChild(input);
    const inField = keyEvent("z", { meta: true, target: input });
    handleSettingsKeyDown(inField, context());
    expect(inField.stopPropagation).toHaveBeenCalled();

    const outside = keyEvent("z", { meta: true });
    handleSettingsKeyDown(outside, context());
    expect(outside.stopPropagation).not.toHaveBeenCalled();
    input.remove();
  });
});
