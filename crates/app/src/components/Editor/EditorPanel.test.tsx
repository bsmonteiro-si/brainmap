import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../../utils/logger", () => ({
  log: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
vi.mock("../../api/bridge", () => ({
  getAPI: () => Promise.resolve({}),
}));

import { useUIStore } from "../../stores/uiStore";
import { useTabStore } from "../../stores/tabStore";
import { useEditorStore } from "../../stores/editorStore";
import type { NoteDetail } from "../../api/types";
import { EditorPanel } from "./EditorPanel";

const UI_INITIAL = useUIStore.getState();
const TABS_INITIAL = useTabStore.getState();
const EDITOR_INITIAL = useEditorStore.getState();

const NOTE: NoteDetail = {
  path: "Concepts/Too big to fail.md",
  title: "Too big to fail",
  note_type: "concept",
  tags: ["finance"],
  status: null,
  created: "2026-12-01",
  modified: "2026-12-01",
  source: null,
  summary: null,
  links: [],
  extra: {},
  body: "Banks and bailouts.\n",
};

beforeEach(() => {
  localStorage.clear();
  useUIStore.setState(UI_INITIAL, true);
  useTabStore.setState(TABS_INITIAL, true);
  useEditorStore.setState(EDITOR_INITIAL, true);
});

afterEach(() => cleanup());

function openNote() {
  useTabStore.getState().openTab(NOTE.path, "note", NOTE.title, NOTE.note_type);
  useEditorStore.setState({ activeNote: NOTE, isLoading: false, viewMode: "edit" });
  render(<EditorPanel />);
}

describe("EditorPanel title area", () => {
  it("hides the title, tags and Edit Metadata of a note and keeps the controls", () => {
    openNote();
    expect(screen.getByRole("heading", { level: 1, name: /Too big to fail/ })).toBeTruthy();
    expect(screen.getByText("finance")).toBeTruthy();
    expect(screen.getByText("Edit Metadata")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hide title" }));

    expect(useUIStore.getState().editorHeaderCollapsed).toBe(true);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByText("finance")).toBeNull();
    expect(screen.queryByText("Edit Metadata")).toBeNull();
    for (const name of ["Edit", "Preview", "Raw", "Show title"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole("button", { name: "Show title" }));
    expect(useUIStore.getState().editorHeaderCollapsed).toBe(false);
    expect(screen.getByRole("heading", { level: 1, name: /Too big to fail/ })).toBeTruthy();
    expect(screen.getByText("Edit Metadata")).toBeTruthy();
  });

  it("opens a note collapsed when the preference is set", () => {
    useUIStore.setState({ editorHeaderCollapsed: true });
    openNote();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("button", { name: "Show title" })).toBeTruthy();
  });

  it("hides the title of an untitled tab", () => {
    const id = useTabStore.getState().createUntitledTab();
    useEditorStore.setState({ isUntitledTab: true, isLoading: false, viewMode: "edit", editedBody: "" });
    render(<EditorPanel />);
    const title = useTabStore.getState().getTab(id)!.title;
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide title" }));
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("hides the file name and path of a plain file", () => {
    const path = "logs/run.txt";
    useTabStore.getState().openTab(path, "plain-file", "run.txt", null);
    useEditorStore.setState({ activePlainFile: { path, body: "ok\n", binary: false }, isLoading: false, viewMode: "edit" });
    render(<EditorPanel />);
    expect(screen.getByRole("heading", { level: 1, name: "run.txt" })).toBeTruthy();
    expect(screen.getByText(path)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide title" }));
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByText(path)).toBeNull();
    expect(screen.getByRole("button", { name: "Show title" })).toBeTruthy();
  });
});
