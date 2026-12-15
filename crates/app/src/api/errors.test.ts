import { describe, it, expect } from "vitest";
import { splitTaggedError } from "./errors";

describe("splitTaggedError", () => {
  it("splits a code from its message", () => {
    expect(splitTaggedError("TEX_BUILD_FAILED: main.tex:3: Undefined control sequence.")).toEqual({
      code: "TEX_BUILD_FAILED",
      message: "main.tex:3: Undefined control sequence.",
    });
  });

  it("leaves a string that has colons but no code untouched", () => {
    expect(splitTaggedError("main.tex:3: Undefined control sequence.")).toEqual({
      code: null,
      message: "main.tex:3: Undefined control sequence.",
    });
    expect(splitTaggedError("Not a .tex file: notes.txt")).toEqual({
      code: null,
      message: "Not a .tex file: notes.txt",
    });
  });

  it("reads the message of an Error object", () => {
    expect(splitTaggedError(new Error("TEX_NOT_ROOT: no \\documentclass"))).toEqual({
      code: "TEX_NOT_ROOT",
      message: "no \\documentclass",
    });
  });

  it("keeps a multi-line message whole", () => {
    expect(splitTaggedError("TEX_BUILD_FAILED: line one\nline two").message).toBe("line one\nline two");
  });
});
