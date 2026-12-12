import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FONT_PRESETS, migrateFontValue } from "./uiStore";

const APP_ROOT = resolve(__dirname, "../..");
const fontsTs = readFileSync(resolve(APP_ROOT, "src/fonts.ts"), "utf8");

/** System families the WebView resolves without bundling (macOS). */
const SYSTEM_FAMILIES = new Set([
  "system-ui", "ui-monospace", "Helvetica Neue", "Georgia", "Monaco", "Menlo", "Courier New", "Andale Mono",
]);

function firstFamily(value: string): string {
  return value.split(",")[0].trim().replace(/^'|'$/g, "");
}

function packageFamilies(pkg: string): Set<string> {
  const dir = resolve(APP_ROOT, "node_modules", pkg);
  const css = ["index.css", "400.css"]
    .map((f) => { try { return readFileSync(resolve(dir, f), "utf8"); } catch { return ""; } })
    .join("\n");
  return new Set([...css.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]));
}

describe("FONT_PRESETS", () => {
  it("has unique labels and values", () => {
    expect(new Set(FONT_PRESETS.map((p) => p.label)).size).toBe(FONT_PRESETS.length);
    expect(new Set(FONT_PRESETS.map((p) => p.value)).size).toBe(FONT_PRESETS.length);
  });

  it("includes Monaco as a monospace preset", () => {
    expect(FONT_PRESETS.find((p) => p.label === "Monaco")?.group).toBe("mono");
  });

  it.each(FONT_PRESETS.filter((p) => !p.pkg))("$label uses a system family", (p) => {
    expect(SYSTEM_FAMILIES.has(firstFamily(p.value))).toBe(true);
  });

  it.each(FONT_PRESETS.filter((p) => p.pkg))("$label is bundled under the family name its value asks for", (p) => {
    expect(packageFamilies(p.pkg!)).toContain(firstFamily(p.value));
    expect(fontsTs).toMatch(new RegExp(`import "${p.pkg!.replace("/", "\\/")}(/[^"]*)?";`));
  });
});

describe("migrateFontValue", () => {
  const legacy = [
    "'Inter', system-ui, sans-serif",
    "'SF Pro Display', 'SF Pro', system-ui, sans-serif",
    "'Roboto', system-ui, sans-serif",
    "'Lora', Georgia, serif",
    "'Merriweather', Georgia, serif",
    "'JetBrains Mono', monospace",
    "'Fira Code', monospace",
    "'Cascadia Code', monospace",
    "'Source Code Pro', monospace",
  ];

  it.each(legacy)("maps legacy preset %s to a current preset", (old) => {
    const migrated = migrateFontValue(old);
    expect(migrated).not.toBe(old);
    expect(FONT_PRESETS.map((p) => p.value)).toContain(migrated);
  });

  it("passes current presets, custom strings and undefined through unchanged", () => {
    for (const p of FONT_PRESETS) expect(migrateFontValue(p.value)).toBe(p.value);
    expect(migrateFontValue("'Operator Mono', monospace")).toBe("'Operator Mono', monospace");
    expect(migrateFontValue(undefined)).toBeUndefined();
  });
});

describe("uiStore initial state", () => {
  afterEach(() => localStorage.removeItem("brainmap:uiPrefs"));

  it("migrates legacy font values persisted in brainmap:uiPrefs", async () => {
    localStorage.setItem("brainmap:uiPrefs", JSON.stringify({
      editorFontFamily: "'JetBrains Mono', monospace",
      uiFontFamily: "'SF Pro Display', 'SF Pro', system-ui, sans-serif",
      headerFontFamily: "'Lora', Georgia, serif",
      canvasPanelFontFamily: "'Inter', system-ui, sans-serif",
      canvasGroupFontFamily: "'Operator Mono', monospace",
    }));
    vi.resetModules();
    const { useUIStore } = await import("./uiStore");
    const s = useUIStore.getState();
    expect(s.editorFontFamily).toBe("'JetBrains Mono Variable', 'JetBrains Mono', monospace");
    expect(s.uiFontFamily).toBe("system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif");
    expect(s.headerFontFamily).toBe("'Lora Variable', 'Lora', Georgia, serif");
    expect(s.canvasPanelFontFamily).toBe("'Inter Variable', 'Inter', system-ui, sans-serif");
    expect(s.canvasGroupFontFamily).toBe("'Operator Mono', monospace");
  });

  it("replaces a header font persisted as the literal \"custom\" with the default", async () => {
    localStorage.setItem("brainmap:uiPrefs", JSON.stringify({ headerFontFamily: "custom" }));
    vi.resetModules();
    const { useUIStore, FONT_PRESETS: presets } = await import("./uiStore");
    expect(useUIStore.getState().headerFontFamily).toBe(presets[0].value);
  });
});
