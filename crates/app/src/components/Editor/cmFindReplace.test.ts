import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { history } from "@codemirror/commands";
import { EditorView, keymap } from "@codemirror/view";
import { SearchQuery, searchPanelOpen } from "@codemirror/search";
import { MAX_COUNTED, describeMatches, findMatches, findReplace, findReplaceKeymap } from "./cmFindReplace";

let view: EditorView;

function open(doc: string, key: "f" | "r" = "f", anchor = 0) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, selection: { anchor }, extensions: [history(), findReplace(), keymap.of(findReplaceKeymap)] }),
  });
  press(view.contentDOM, key);
}

function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  // jsdom reports a platform where CodeMirror's Mod is Ctrl.
  const ctrlKey = init.ctrlKey ?? (key === "f" || key === "r");
  fireEvent.keyDown(target, { key, keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, ...init, ctrlKey });
}

const find = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Find" });
const replace = () => screen.getByLabelText<HTMLInputElement>("Replace with");
const bar = () => screen.getByRole("search");
const count = () => screen.getByRole("status").textContent;
const type = (field: HTMLInputElement, value: string) => fireEvent.input(field, { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const selected = () => {
  const { from, to } = view.state.selection.main;
  return [from, to];
};

afterEach(() => view.destroy());

describe("find and replace bar", () => {
  it("opens at the top with the find field focused and replace hidden", () => {
    open("text");

    expect(bar().parentElement!.classList.contains("cm-panels-top")).toBe(true);
    expect(document.activeElement).toBe(find());
    expect(bar().classList.contains("cm-find--replace")).toBe(false);
  });

  it("opens with replace on Mod-r, also when find is already open", () => {
    open("text");

    press(find(), "r");

    expect(bar().classList.contains("cm-find--replace")).toBe(true);
    expect(screen.getByRole("button", { name: "Toggle replace" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("goes to the first match after the cursor while the text is typed", () => {
    open("one two one two", "f", 5);

    type(find(), "o");
    expect(selected()).toEqual([6, 7]);
    type(find(), "on");
    expect(selected()).toEqual([8, 10]);

    expect(count()).toBe("2 of 2");
  });

  it("moves between matches with Enter and Shift+Enter", () => {
    open("a b a b a");
    type(find(), "a");
    expect(count()).toBe("1 of 3");

    press(find(), "Enter");
    expect(count()).toBe("2 of 3");
    press(find(), "Enter", { shiftKey: true });
    expect(count()).toBe("1 of 3");
  });

  it("says when nothing is found or the expression is invalid, and disables the actions", () => {
    open("text");

    type(find(), "zzz");
    expect(count()).toBe("No results");
    expect(screen.getByRole("button", { name: "Next match" }).getAttribute("aria-disabled")).toBe("true");

    click("Regular expression");
    type(find(), "(");
    expect(count()).toBe("Invalid expression");
  });

  it("applies the case, word and expression options", () => {
    open("Cat cat catalog");
    type(find(), "cat");
    expect(count()).toBe("1 of 3");

    click("Match case");
    expect(count()).toBe("1 of 2");
    expect(selected()).toEqual([4, 7]);
    click("Whole word");
    expect(count()).toBe("1 of 1");
    click("Whole word");
    click("Regular expression");
    type(find(), "c.t");
    expect(count()).toBe("1 of 2");
    click("Whole word");
    expect(screen.getByRole("button", { name: "Whole word" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("replaces one match with Enter and all with Mod-Enter", () => {
    open("a a a", "r");
    type(find(), "a");
    type(replace(), "b");

    press(replace(), "Enter");
    expect(view.state.doc.toString()).toBe("b a a");
    expect(count()).toBe("1 of 2");

    press(replace(), "Enter", { ctrlKey: true });
    expect(view.state.doc.toString()).toBe("b b b");
    expect(count()).toBe("No results");
  });

  it("does not move the selection when only the replacement changes", () => {
    open("a a a", "r");
    type(find(), "a");
    view.dispatch({ selection: { anchor: 3 } });

    type(replace(), "b");

    expect(selected()).toEqual([3, 3]);
  });

  it("goes and replaces with the buttons, and keeps the focus", () => {
    open("a a a a", "r");
    type(find(), "a");
    type(replace(), "b");
    find().focus();

    click("Next match");
    expect(selected()).toEqual([2, 3]);
    click("Previous match");
    expect(selected()).toEqual([0, 1]);
    click("Replace");
    expect(view.state.doc.toString()).toBe("b a a a");
    click("Replace all");
    expect(view.state.doc.toString()).toBe("b b b b");

    // The browser moves the focus on mousedown, unless it is prevented.
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Replace all" }))).toBe(false);
    expect(document.activeElement).toBe(find());
  });

  it("undoes and redoes a replace with the focus in the bar", () => {
    open("a a", "r");
    type(find(), "a");
    type(replace(), "b");
    press(replace(), "Enter", { ctrlKey: true });

    press(replace(), "z", { ctrlKey: true });
    expect(view.state.doc.toString()).toBe("a a");
    press(replace(), "z", { ctrlKey: true, shiftKey: true });
    expect(view.state.doc.toString()).toBe("b b");
  });

  it("leaves undo to the field while the user types in it", () => {
    open("a", "r");
    type(find(), "a");
    type(replace(), "b!");
    press(replace(), "Enter");
    type(find(), "x");

    const handled = !fireEvent.keyDown(find(), { key: "z", ctrlKey: true });

    expect(handled).toBe(false);
    expect(view.state.doc.toString()).toBe("b!");
  });

  it("finds and writes LaTeX commands as they are", () => {
    open("x and \\theta", "r");
    type(find(), "\\theta");
    expect(count()).toBe("1 of 1");

    type(find(), "x");
    type(replace(), "\\nabla");
    click("Replace all");
    expect(view.state.doc.toString()).toBe("\\nabla and \\theta");
  });

  it("does not search for the replacement when it is opened again", () => {
    open("cat cat", "r");
    type(find(), "cat");
    type(replace(), "dog");
    for (let i = 0; i < 2; i++) press(replace(), "Enter");
    expect(view.state.doc.toString()).toBe("dog dog");
    press(replace(), "Escape");

    press(view.contentDOM, "r");

    expect(find().value).toBe("cat");
  });

  it("takes the focus into the bar when a replace is clicked from elsewhere in the app", () => {
    open("a a", "r");
    type(find(), "a");
    type(replace(), "b");
    (document.activeElement as HTMLElement).blur();

    click("Replace all");

    expect(document.activeElement).toBe(replace());
  });

  it("counts again after a pause in the edits of a large file", () => {
    // Not animation frames: jsdom cannot measure the text.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    open("a " + ".".repeat(250_000));
    type(find(), "a");

    view.dispatch({ changes: { from: 0, insert: "a " } });
    expect(count()).toBe("1 of 1");
    vi.advanceTimersByTime(300);

    expect(count()).toBe("2 of 2");
    vi.useRealTimers();
  });

  it("lets Escape in the editor through to the app only when the bar is closed", () => {
    open("text");
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);

    press(view.contentDOM, "Escape");
    expect(searchPanelOpen(view.state)).toBe(false);
    expect(onWindow).not.toHaveBeenCalled();
    press(view.contentDOM, "Escape");
    expect(onWindow).toHaveBeenCalledOnce();

    window.removeEventListener("keydown", onWindow);
  });

  it.each(["f", "r"] as const)("keeps the search and the replacement on Mod-%s in the bar", (key) => {
    open("1 22 333", "r");
    click("Regular expression");
    type(find(), "\\d+");
    type(replace(), "X");

    press(replace(), key);

    expect(find().value).toBe("\\d+");
    expect(replace().value).toBe("X");
    expect(document.activeElement).toBe(find());
  });

  it("keeps the search and the replacement when it is closed and opened again", () => {
    open("Cat cat", "r");
    type(find(), "cat");
    type(replace(), "dog");
    press(replace(), "Escape");

    press(view.contentDOM, "r");
    expect([find().value, replace().value]).toEqual(["cat", "dog"]);

    // Text selected by the user is a new search.
    press(find(), "Escape");
    view.dispatch({ selection: { anchor: 0, head: 2 } });
    press(view.contentDOM, "r");
    expect([find().value, replace().value]).toEqual(["Ca", "dog"]);
  });

  it("ignores the Enter that ends an IME composition", () => {
    open("a a", "r");
    type(find(), "a");
    type(replace(), "b");

    press(replace(), "Enter", { keyCode: 229 });

    expect(view.state.doc.toString()).toBe("a a");
  });

  it("switches the options with their shortcuts", () => {
    open("Cat cat");
    type(find(), "cat");

    press(find(), "ç", { code: "KeyC", altKey: true, ctrlKey: true });

    expect(screen.getByRole("button", { name: "Match case" }).getAttribute("aria-pressed")).toBe("true");
    expect(count()).toBe("1 of 1");
  });

  it("finds the next match past the counting limit", () => {
    const at = 2 * (MAX_COUNTED + 100);
    open("a ".repeat(MAX_COUNTED + 1000), "f", at);

    type(find(), "a");

    expect(selected()).toEqual([at, at + 1]);
    press(find(), "Escape");
    press(view.contentDOM, "f");
    expect(find().value).toBe("a");
  });

  it("moves with Tab from the find field to the replace field and back", () => {
    open("text", "r");

    press(find(), "Tab");
    expect(document.activeElement).toBe(replace());
    press(replace(), "Tab", { shiftKey: true });
    expect(document.activeElement).toBe(find());
  });

  it("recounts when the document changes", () => {
    open("a a");
    type(find(), "a");

    view.dispatch({ changes: { from: 3, insert: " a" } });

    expect(count()).toBe("1 of 3");
  });

  it("closes with Escape, and with the button", () => {
    open("text");
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    press(find(), "Escape");
    window.removeEventListener("keydown", onWindow);
    expect(searchPanelOpen(view.state)).toBe(false);
    // The app would leave focus mode.
    expect(onWindow).not.toHaveBeenCalled();

    press(view.contentDOM, "f");
    click("Close");
    expect(searchPanelOpen(view.state)).toBe(false);
    expect(document.activeElement).toBe(view.contentDOM);
  });

  it("stops counting at the limit", () => {
    const state = EditorState.create({ doc: "a".repeat(MAX_COUNTED + 10) });
    const query = new SearchQuery({ search: "a" });

    const matches = findMatches(state, query);

    expect(matches).toHaveLength(MAX_COUNTED);
    expect(describeMatches(state, query, matches)).toBe(`${MAX_COUNTED}+ results`);
  });
});
