import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PlainFileErrorPlaceholder } from "./PlainFileErrorPlaceholder";

describe("PlainFileErrorPlaceholder", () => {
  it("shows the file name derived from the path", () => {
    render(<PlainFileErrorPlaceholder path="data/pasquini/metrics.csv" message="File too large." />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("metrics.csv");
  });

  it("falls back to the full path when there is no basename", () => {
    render(<PlainFileErrorPlaceholder path="bare" message="msg" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("bare");
  });

  it("displays the error message and the external-app hint", () => {
    render(<PlainFileErrorPlaceholder path="f.csv" message="File too large to display (17.0 MB)." />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/File too large to display/);
    expect(alert.textContent).toMatch(/Open this file in an external application/);
  });

  it("renders the full path in the meta row", () => {
    render(<PlainFileErrorPlaceholder path="a/b/c.csv" message="m" />);
    expect(screen.getByText("a/b/c.csv")).not.toBeNull();
  });
});
