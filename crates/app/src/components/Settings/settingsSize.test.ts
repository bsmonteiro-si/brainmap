import { describe, it, expect } from "vitest";
import { clampSettingsSize, resolveSettingsSize, settingsSizeBounds } from "./settingsSize";

const LARGE = { width: 1600, height: 1000 };

describe("resolveSettingsSize", () => {
  it("uses the preferred size when nothing is stored", () => {
    expect(resolveSettingsSize(null, LARGE)).toEqual({ width: 1080, height: 720 });
  });

  it("replaces a size below the minimum, such as the old 640 px default", () => {
    expect(resolveSettingsSize({ width: 640, height: 400 }, LARGE)).toEqual({ width: 1080, height: 720 });
  });

  it("keeps a stored size that fits", () => {
    expect(resolveSettingsSize({ width: 900, height: 600 }, LARGE)).toEqual({ width: 900, height: 600 });
  });

  it("clamps a stored size larger than the viewport", () => {
    const size = resolveSettingsSize({ width: 1500, height: 950 }, { width: 1000, height: 700 });
    expect(size.width).toBeLessThanOrEqual(1000);
    expect(size.height).toBeLessThanOrEqual(700);
  });

  it("never sets a minimum larger than the maximum on a small window", () => {
    const { min, max } = settingsSizeBounds({ width: 700, height: 420 });
    expect(min.width).toBeLessThanOrEqual(max.width);
    expect(min.height).toBeLessThanOrEqual(max.height);
    const size = resolveSettingsSize({ width: 900, height: 600 }, { width: 700, height: 420 });
    expect(size.width).toBeLessThanOrEqual(700);
    expect(size.height).toBeLessThanOrEqual(420);
  });

  it("fits a viewport that UI zoom has halved", () => {
    // A 1600 × 1000 window at zoom 2 is 800 × 500 CSS px.
    const size = resolveSettingsSize(null, { width: LARGE.width / 2, height: LARGE.height / 2 });
    expect(size.width).toBeLessThanOrEqual(800);
    expect(size.height).toBeLessThanOrEqual(500);
  });
});

describe("clampSettingsSize", () => {
  it("holds a dragged size between the minimum and the viewport", () => {
    expect(clampSettingsSize({ width: 100, height: 100 }, LARGE)).toEqual({ width: 760, height: 480 });
    const big = clampSettingsSize({ width: 5000, height: 5000 }, LARGE);
    expect(big.width).toBeLessThanOrEqual(LARGE.width);
    expect(big.height).toBeLessThanOrEqual(LARGE.height);
  });
});
