import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({}),
}));

vi.mock("../../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

import { PreviewLayer } from "./PreviewLayer";

function renderLayer(active: boolean, notePath: string, content: string) {
  const view = render(<PreviewLayer active={active} notePath={notePath} content={content} />);
  return (next: { active: boolean; notePath: string; content: string }) =>
    view.rerender(<PreviewLayer active={next.active} notePath={next.notePath} content={next.content} />);
}

describe("PreviewLayer", () => {
  it("keeps the last shown content while hidden and shows the latest when activated", () => {
    const update = renderLayer(false, "a.md", "first version");
    expect(screen.getByText("first version")).toBeTruthy();

    update({ active: false, notePath: "a.md", content: "typed while hidden" });
    expect(screen.getByText("first version")).toBeTruthy();
    expect(screen.queryByText("typed while hidden")).toBeNull();

    update({ active: true, notePath: "a.md", content: "typed while hidden" });
    expect(screen.getByText("typed while hidden")).toBeTruthy();
  });

  it("refreshes on a path change while hidden and shows the latest edit when activated", () => {
    const update = renderLayer(false, "a.md", "note a");

    update({ active: false, notePath: "b.md", content: "note b" });
    expect(screen.getByText("note b")).toBeTruthy();
    expect(screen.queryByText("note a")).toBeNull();

    update({ active: false, notePath: "b.md", content: "note b edited" });
    expect(screen.getByText("note b")).toBeTruthy();

    update({ active: true, notePath: "b.md", content: "note b edited" });
    expect(screen.getByText("note b edited")).toBeTruthy();
  });

  it("follows edits while shown and after being hidden and shown again", () => {
    const update = renderLayer(true, "a.md", "one");
    update({ active: true, notePath: "a.md", content: "two" });
    expect(screen.getByText("two")).toBeTruthy();

    update({ active: false, notePath: "a.md", content: "three" });
    expect(screen.getByText("two")).toBeTruthy();

    update({ active: true, notePath: "a.md", content: "three" });
    expect(screen.getByText("three")).toBeTruthy();
  });

  it("restores each file's own scroll offset when the path changes", () => {
    const props = (notePath: string) => ({ active: true, notePath, content: `body of ${notePath}` });
    const view = render(<PreviewLayer {...props("scroll-a.md")} />);
    const layer = view.container.firstElementChild as HTMLElement;

    layer.scrollTop = 640;
    fireEvent.scroll(layer);

    view.rerender(<PreviewLayer {...props("scroll-b.md")} />);
    expect(layer.scrollTop).toBe(0);
    layer.scrollTop = 75;
    fireEvent.scroll(layer);

    view.rerender(<PreviewLayer {...props("scroll-a.md")} />);
    expect(layer.scrollTop).toBe(640);

    view.rerender(<PreviewLayer {...props("scroll-b.md")} />);
    expect(layer.scrollTop).toBe(75);
  });
});

describe("PreviewLayer scroll restore while the content is still growing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reapplies the saved offset as the content grows and does not record the clamped offset", () => {
    const observers: Array<() => void> = [];
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { observers.push(callback); }
      observe() {}
      disconnect() {}
    });
    const props = (notePath: string) => ({ active: true, notePath, content: `body of ${notePath}` });
    const view = render(<PreviewLayer {...props("grow-a.md")} />);
    const layer = view.container.firstElementChild as HTMLElement;
    // jsdom has no layout: model a content height that caps scrollTop.
    let maxScroll = 10_000;
    let scrollTop = 0;
    Object.defineProperty(layer, "scrollTop", {
      get: () => scrollTop,
      set: (value: number) => { scrollTop = Math.min(value, maxScroll); },
    });

    layer.scrollTop = 640;
    fireEvent.scroll(layer);
    view.rerender(<PreviewLayer {...props("grow-b.md")} />);

    maxScroll = 200; // images above the offset have not loaded yet
    view.rerender(<PreviewLayer {...props("grow-a.md")} />);
    expect(layer.scrollTop).toBe(200);
    fireEvent.scroll(layer);

    maxScroll = 10_000;
    observers.forEach((callback) => callback());
    expect(layer.scrollTop).toBe(640);

    view.rerender(<PreviewLayer {...props("grow-b.md")} />);
    view.rerender(<PreviewLayer {...props("grow-a.md")} />);
    expect(layer.scrollTop).toBe(640);
  });

  it("ends the restore when the user scrolls away from the applied offset", () => {
    const observers: Array<() => void> = [];
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { observers.push(callback); }
      observe() {}
      disconnect() {}
    });
    const props = (notePath: string) => ({ active: true, notePath, content: `body of ${notePath}` });
    const view = render(<PreviewLayer {...props("user-a.md")} />);
    const layer = view.container.firstElementChild as HTMLElement;
    let maxScroll = 10_000;
    let scrollTop = 0;
    Object.defineProperty(layer, "scrollTop", {
      get: () => scrollTop,
      set: (value: number) => { scrollTop = Math.min(value, maxScroll); },
    });
    layer.scrollTop = 640;
    fireEvent.scroll(layer);
    view.rerender(<PreviewLayer {...props("user-b.md")} />);

    maxScroll = 200;
    view.rerender(<PreviewLayer {...props("user-a.md")} />);
    layer.scrollTop = 120;
    fireEvent.scroll(layer);
    maxScroll = 10_000;
    observers.forEach((callback) => callback());
    expect(layer.scrollTop).toBe(120);

    view.rerender(<PreviewLayer {...props("user-b.md")} />);
    view.rerender(<PreviewLayer {...props("user-a.md")} />);
    expect(layer.scrollTop).toBe(120);
  });
});
