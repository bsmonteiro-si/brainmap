import { describe, it, expect, vi, beforeEach } from "vitest";
import { useTabStore } from "../../stores/tabStore";

vi.mock("../../api/bridge", () => ({
  getAPI: () =>
    Promise.resolve({
      readCsvFile: vi.fn(),
    }),
}));

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

describe("CSV tab kind in tabStore", () => {
  beforeEach(() => {
    useTabStore.getState().reset();
  });

  it("tab kind 'csv' is accepted by openTab", () => {
    useTabStore.getState().openTab("data.csv", "csv", "data.csv", null);
    const tab = useTabStore.getState().getTab("data.csv");
    expect(tab).toBeDefined();
    expect(tab!.kind).toBe("csv");
  });

  it("accepts a .tsv path under the 'csv' kind", () => {
    useTabStore.getState().openTab("data.tsv", "csv", "data.tsv", null);
    const tab = useTabStore.getState().getTab("data.tsv");
    expect(tab!.kind).toBe("csv");
  });

  it("closeTab removes a csv tab", () => {
    useTabStore.getState().openTab("d.csv", "csv", "d.csv", null);
    expect(useTabStore.getState().tabs).toHaveLength(1);
    useTabStore.getState().closeTab("d.csv");
    expect(useTabStore.getState().tabs).toHaveLength(0);
  });

  it("navigateToActiveTab handles csv tabs via clearForCustomTab", async () => {
    const { useEditorStore } = await import("../../stores/editorStore");
    const clearSpy = vi.spyOn(useEditorStore.getState(), "clearForCustomTab");

    useTabStore.getState().openTab("data.csv", "csv", "data.csv", null);
    useTabStore.getState().openTab("other.md", "note", "Other", "concept");
    useTabStore.getState().activateTab("other.md");

    const { closeTabAndNavigateNext } = await import("../../stores/tabActions");
    closeTabAndNavigateNext("other.md");

    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});
