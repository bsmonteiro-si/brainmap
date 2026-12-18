import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

import { useUIStore, BULLET_PRESETS } from "../../stores/uiStore";
import { SettingsEditorPreview } from "./SettingsEditorPreview";

const INITIAL = useUIStore.getState();

beforeEach(() => {
  localStorage.clear();
  useUIStore.setState(INITIAL, true);
});

afterEach(() => cleanup());

describe("SettingsEditorPreview", () => {
  it("renders the sample note read-only", () => {
    render(<SettingsEditorPreview />);
    const textbox = screen.getByRole("textbox");
    expect(textbox.getAttribute("contenteditable")).toBe("false");
    expect(screen.getByRole("complementary", { name: "Live preview" }).textContent).toContain("Smoking and lung cancer");
  });

  it("rebuilds with the new bullet style", () => {
    useUIStore.setState({ bulletStyle: "classic" });
    render(<SettingsEditorPreview />);
    expect(screen.getAllByText(BULLET_PRESETS.classic[0]).length).toBeGreaterThan(0);
    act(() => useUIStore.setState({ bulletStyle: "arrow" }));
    expect(screen.queryAllByText(BULLET_PRESETS.classic[0])).toHaveLength(0);
    expect(screen.getAllByText(BULLET_PRESETS.arrow[0]).length).toBeGreaterThan(0);
  });

  it("takes the editor panel's own theme when it overrides the app theme", () => {
    useUIStore.setState({ theme: "dark", effectiveTheme: "dark", editorTheme: "light", effectiveEditorTheme: "light" });
    render(<SettingsEditorPreview />);
    expect(screen.getByRole("complementary", { name: "Live preview" }).getAttribute("data-theme")).toBe("light");
  });

  it("inherits the app theme when the editor panel has no override", () => {
    useUIStore.setState({ editorTheme: "inherit" });
    render(<SettingsEditorPreview />);
    expect(screen.getByRole("complementary", { name: "Live preview" }).getAttribute("data-theme")).toBeNull();
  });
});
