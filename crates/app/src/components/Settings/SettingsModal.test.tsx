import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, within, act, cleanup } from "@testing-library/react";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({}),
}));

import { useUIStore } from "../../stores/uiStore";
import { SettingsModal, HIGHLIGHT_MS } from "./SettingsModal";
import { SETTINGS, SETTINGS_SECTIONS, settingsCount } from "./settingsRegistry";

const INITIAL = useUIStore.getState();

/** State that reveals every conditional row, for the parity check. */
const REVEAL_ALL = { arrowLigatures: true, canvasSnapToGrid: true, canvasBackgroundVariant: "dots" };

function renderModal() {
  useUIStore.setState({ settingsOpen: true });
  return render(<SettingsModal />);
}

function openSection(label: string) {
  const tiles = screen.getByRole("navigation", { name: "Setting areas" });
  fireEvent.click(within(tiles).getByRole("button", { name: new RegExp(`^${label},`) }));
}

function renderedSettingIds(): string[] {
  return Array.from(document.querySelectorAll("[data-setting-id]")).map((el) => el.getAttribute("data-setting-id")!);
}

beforeEach(() => {
  localStorage.clear();
  useUIStore.setState(INITIAL, true);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SettingsModal, Home", () => {
  it("opens on Home with focus on the dialog and a tile per section", () => {
    renderModal();
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(document.activeElement).toBe(dialog);
    const tiles = within(screen.getByRole("navigation", { name: "Setting areas" })).getAllByRole("button");
    expect(tiles).toHaveLength(SETTINGS_SECTIONS.length);
    for (const section of SETTINGS_SECTIONS) {
      screen.getByRole("button", { name: `${section.label}, ${settingsCount(section.id)} settings` });
    }
  });

  it("quick toggles change the store", () => {
    useUIStore.setState({ showLineNumbers: false, lineWrapping: false, spellCheck: false, canvasShowMinimap: false });
    renderModal();
    const quick = within(screen.getByRole("group", { name: "Quick toggles" }));
    const cases = [
      ["Line numbers", "showLineNumbers"],
      ["Line wrapping", "lineWrapping"],
      ["Spell check", "spellCheck"],
      ["Minimap", "canvasShowMinimap"],
    ] as const;
    for (const [name, key] of cases) {
      const toggle = quick.getByRole("switch", { name });
      fireEvent.click(toggle);
      expect(useUIStore.getState()[key]).toBe(true);
      expect(toggle.getAttribute("aria-checked")).toBe("true");
    }
  });

  it("a tile opens its section and Overview returns Home", () => {
    renderModal();
    openSection("Canvas");
    expect(screen.getByRole("heading", { name: "Canvas" })).toBeTruthy();
    const sidebar = within(screen.getByRole("navigation", { name: "Settings sections" }));
    expect(sidebar.getByRole("button", { name: /Canvas/ }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(sidebar.getByRole("button", { name: /Graph/ }));
    expect(screen.getByRole("heading", { name: "Graph" })).toBeTruthy();
    fireEvent.click(sidebar.getByRole("button", { name: "Overview" }));
    expect(screen.getByRole("group", { name: "Quick toggles" })).toBeTruthy();
  });
});

describe("SettingsModal, sections", () => {
  it.each(SETTINGS_SECTIONS.map((s) => [s.label, s.id] as const))(
    "%s renders exactly the registry's rows",
    (label, id) => {
      useUIStore.setState(REVEAL_ALL);
      renderModal();
      openSection(label);
      const expected = SETTINGS.filter((s) => s.section === id).map((s) => s.id).sort();
      expect(renderedSettingIds().sort()).toEqual(expected);
    },
  );

  it.each(SETTINGS_SECTIONS.map((s) => [s.label] as const))(
    "every control in %s has an accessible name",
    (label) => {
      useUIStore.setState(REVEAL_ALL);
      renderModal();
      openSection(label);
      const content = screen.getByRole("dialog");
      const controls = [
        ...within(content).queryAllByRole("switch"),
        ...within(content).queryAllByRole("slider"),
        ...within(content).queryAllByRole("combobox"),
        // <optgroup> also has role "group"; its name is its label attribute.
        ...within(content).queryAllByRole("group").filter((el) => el.tagName !== "OPTGROUP"),
      ];
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        const labelledBy = control.getAttribute("aria-labelledby");
        const name = control.getAttribute("aria-label") ?? (labelledBy ? document.getElementById(labelledBy)?.textContent : null);
        expect(name, control.outerHTML.slice(0, 120)).toBeTruthy();
      }
    },
  );

  it("theme cards set the theme, including System", () => {
    useUIStore.setState({ theme: "dark" });
    renderModal();
    openSection("Appearance");
    const gallery = within(screen.getByRole("group", { name: "Theme" }));
    fireEvent.click(gallery.getByRole("button", { name: /Nord/ }));
    expect(useUIStore.getState().theme).toBe("nord");
    expect(gallery.getByRole("button", { name: /Nord/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(gallery.getByRole("button", { name: /System/ }));
    expect(useUIStore.getState().theme).toBe("system");
  });

  it("button groups and chips change the store", () => {
    useUIStore.setState({ editorIndentSize: 2, arrowLigatures: true, arrowEnabledTypes: ["->"] });
    renderModal();
    openSection("Editor");
    const indent = within(screen.getByRole("group", { name: "Indent size" }));
    fireEvent.click(indent.getByRole("button", { name: "4 spaces" }));
    expect(useUIStore.getState().editorIndentSize).toBe(4);
    expect(indent.getByRole("button", { name: "4 spaces" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(screen.getByRole("navigation", { name: "Settings sections" })).getByRole("button", { name: /Formatting/ }));
    const arrows = within(screen.getByRole("group", { name: "Arrow types" }));
    fireEvent.click(arrows.getByRole("button", { name: /double right/ }));
    expect(useUIStore.getState().arrowEnabledTypes).toContain("=>");
  });

  it("reset buttons restore their card's defaults", () => {
    useUIStore.setState({ nodeLabelSize: 20, tooltipFontSize: 26 });
    renderModal();
    openSection("Graph");
    fireEvent.click(screen.getByRole("button", { name: "Reset node sizes" }));
    expect(useUIStore.getState().nodeLabelSize).toBe(INITIAL.nodeLabelSize);
    expect(useUIStore.getState().tooltipFontSize).toBe(26);
    fireEvent.click(screen.getByRole("button", { name: "Reset tooltip sizes" }));
    expect(useUIStore.getState().tooltipFontSize).toBe(INITIAL.tooltipFontSize);
  });
});

describe("SettingsModal, search", () => {
  it("shows grouped results and jumps to the row, highlighted for a while", () => {
    vi.useFakeTimers();
    renderModal();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "spell" } });
    const results = screen.getByRole("region", { name: "Editor" });
    fireEvent.click(within(results).getByRole("button", { name: /Spell check/ }));

    const row = document.querySelector('[data-setting-id="editor.spellCheck"]')!;
    expect(row.getAttribute("data-highlighted")).toBe("true");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(HIGHLIGHT_MS + 10); });
    expect(row.getAttribute("data-highlighted")).toBeNull();
  });

  it("falls back to the row that reveals a hidden one", () => {
    useUIStore.setState({ arrowLigatures: false });
    renderModal();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "arrow types" } });
    fireEvent.click(screen.getByRole("button", { name: /Arrow types/ }));
    expect(document.querySelector('[data-setting-id="formatting.arrowTypes"]')).toBeNull();
    expect(document.querySelector('[data-setting-id="formatting.arrowLigatures"]')!.getAttribute("data-highlighted")).toBe("true");
  });

  it("Escape clears the query first, then closes", () => {
    renderModal();
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    fireEvent.change(search, { target: { value: "font" } });
    fireEvent.keyDown(search, { key: "Escape" });
    expect((search as HTMLInputElement).value).toBe("");
    expect(useUIStore.getState().settingsOpen).toBe(true);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(useUIStore.getState().settingsOpen).toBe(false);
  });
});

describe("SettingsModal, keyboard and mouse", () => {
  it("keeps plain keys from window listeners behind it but lets ⌘ shortcuts through", () => {
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    try {
      renderModal();
      const dialog = screen.getByRole("dialog");
      fireEvent.keyDown(dialog, { key: " " });
      fireEvent.keyDown(dialog, { key: "v" });
      expect(behind).not.toHaveBeenCalled();
      fireEvent.keyDown(dialog, { key: "s", metaKey: true });
      expect(behind).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", behind);
    }
  });

  it("⌘F focuses the search field", () => {
    renderModal();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "f", metaKey: true });
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search settings" }));
  });

  it("a mousedown on the search field does not start a drag", () => {
    renderModal();
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    fireEvent.mouseDown(search, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 200, clientY: 200 });
    fireEvent.mouseUp(window);
    expect(useUIStore.getState().settingsPosition).toBeNull();
  });

  it("keeps focus in the dialog when the focused tile, result or sidebar button goes away", () => {
    renderModal();
    const dialog = screen.getByRole("dialog");
    const tile = screen.getByRole("button", { name: /^Editor,/ });
    tile.focus();
    fireEvent.click(tile);
    expect(dialog.contains(document.activeElement)).toBe(true);

    const overview = within(screen.getByRole("navigation", { name: "Settings sections" })).getByRole("button", { name: "Overview" });
    overview.focus();
    fireEvent.click(overview);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("closes on a click on the overlay but not on a drag that ends there", () => {
    renderModal();
    const dialog = screen.getByRole("dialog");
    const overlay = dialog.parentElement!;
    fireEvent.mouseDown(dialog);
    fireEvent.click(overlay);
    expect(useUIStore.getState().settingsOpen).toBe(true);
    fireEvent.mouseDown(overlay);
    fireEvent.click(overlay);
    expect(useUIStore.getState().settingsOpen).toBe(false);
  });

  it("returns focus to where it was when it closes", () => {
    const before = document.createElement("button");
    document.body.appendChild(before);
    before.focus();
    const { unmount } = renderModal();
    expect(document.activeElement).not.toBe(before);
    unmount();
    expect(document.activeElement).toBe(before);
    before.remove();
  });
});
