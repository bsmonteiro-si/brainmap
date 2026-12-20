import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
vi.mock("../../api/bridge", () => ({
  getAPI: () =>
    Promise.resolve({
      resolvePdfPath: async (path: string) => ({ absolute_path: `/ws/${path}` }),
      loadPdfHighlights: async () => [],
    }),
}));
// A document with no pages: the viewer reaches its loaded state without
// rendering any page, which is all the title-area tests need.
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  TextLayer: class {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 0,
      getPage: async () => ({ getViewport: () => ({ width: 600, height: 800 }) }),
      destroy: () => {},
    }),
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.mjs?url", () => ({ default: "" }));

import { useUIStore } from "../../stores/uiStore";
import { PdfViewer } from "./PdfViewer";

const UI_INITIAL = useUIStore.getState();

beforeEach(() => {
  localStorage.clear();
  useUIStore.setState(UI_INITIAL, true);
  window.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => cleanup());

describe("PdfViewer title area", () => {
  it("hides the file name and path and keeps the PDF toolbar", async () => {
    render(<PdfViewer path="papers/doll-hill.pdf" />);
    const toggle = await screen.findByRole("button", { name: "Hide title" });
    expect(screen.getByRole("heading", { level: 1, name: "doll-hill.pdf" })).toBeTruthy();
    expect(screen.getByText("papers/doll-hill.pdf")).toBeTruthy();

    fireEvent.click(toggle);

    expect(useUIStore.getState().editorHeaderCollapsed).toBe(true);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByText("papers/doll-hill.pdf")).toBeNull();
    expect(screen.getByRole("button", { name: /Copy to Note/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show title" })).toBeTruthy();
  });
});
