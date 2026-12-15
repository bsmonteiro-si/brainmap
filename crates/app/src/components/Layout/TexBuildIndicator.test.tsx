import { describe, it, expect, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { TexBuildIndicator } from "./TexBuildIndicator";
import { useTexBuildStore } from "../../stores/texBuildStore";

beforeEach(() => {
  useTexBuildStore.setState({ building: [] });
});

describe("TexBuildIndicator", () => {
  it("renders nothing while no build runs", () => {
    render(<TexBuildIndicator />);

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names the document being built and disappears when the build ends", () => {
    render(<TexBuildIndicator />);

    act(() => useTexBuildStore.getState().begin("book/main.tex"));
    expect(screen.getByRole("status").textContent).toBe("Building main.tex…");

    act(() => useTexBuildStore.getState().end("book/main.tex"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("counts documents when several build at once", () => {
    render(<TexBuildIndicator />);

    act(() => {
      useTexBuildStore.getState().begin("a/main.tex");
      useTexBuildStore.getState().begin("b/main.tex");
    });

    expect(screen.getByRole("status").textContent).toBe("Building 2 LaTeX documents…");
  });
});
