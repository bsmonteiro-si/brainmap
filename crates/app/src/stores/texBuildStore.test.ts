import { describe, it, expect, beforeEach } from "vitest";
import { texBuildLabel, useTexBuildStore } from "./texBuildStore";

beforeEach(() => {
  useTexBuildStore.setState({ building: [] });
});

describe("texBuildStore", () => {
  it("tracks a build from begin to end", () => {
    useTexBuildStore.getState().begin("book/main.tex");
    expect(useTexBuildStore.getState().building).toEqual(["book/main.tex"]);

    useTexBuildStore.getState().end("book/main.tex");
    expect(useTexBuildStore.getState().building).toEqual([]);
  });

  it("keeps a path listed until every request for it has ended", () => {
    const { begin, end } = useTexBuildStore.getState();
    begin("main.tex");
    begin("main.tex");

    end("main.tex");
    expect(texBuildLabel(useTexBuildStore.getState().building)).toBe("Building main.tex…");

    end("main.tex");
    expect(texBuildLabel(useTexBuildStore.getState().building)).toBeNull();
  });

  it("ignores the end of a build it does not know", () => {
    useTexBuildStore.getState().begin("a.tex");

    useTexBuildStore.getState().end("b.tex");

    expect(useTexBuildStore.getState().building).toEqual(["a.tex"]);
  });
});

describe("texBuildLabel", () => {
  it("counts each document once", () => {
    expect(texBuildLabel(["a/main.tex", "a/main.tex", "b/main.tex"])).toBe("Building 2 LaTeX documents…");
  });
});
