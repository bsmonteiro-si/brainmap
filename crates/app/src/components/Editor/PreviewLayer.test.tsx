import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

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
});
