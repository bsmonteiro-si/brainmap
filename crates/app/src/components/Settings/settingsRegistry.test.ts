import { describe, it, expect } from "vitest";
import { SETTINGS, SETTINGS_SECTIONS, getSetting, settingsCount } from "./settingsRegistry";

describe("settings registry", () => {
  it("has unique ids", () => {
    const ids = SETTINGS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("points every dependsOn at a row of the same section", () => {
    for (const entry of SETTINGS.filter((s) => s.dependsOn)) {
      const parent = getSetting(entry.dependsOn!);
      expect(parent.section).toBe(entry.section);
    }
  });

  it("gives every section at least one row and counts them all", () => {
    for (const section of SETTINGS_SECTIONS) {
      expect(settingsCount(section.id)).toBeGreaterThan(0);
    }
    const sum = SETTINGS_SECTIONS.reduce((n, s) => n + settingsCount(s.id), 0);
    expect(sum).toBe(settingsCount());
  });

  it("rejects an unknown id", () => {
    expect(() => getSetting("nope.nothing")).toThrow(/Unknown setting id/);
  });
});
