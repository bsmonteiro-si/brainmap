import { redo, undo } from "@codemirror/commands";
import { EditorView, runScopeHandlers, type KeyBinding, type Panel, type ViewUpdate } from "@codemirror/view";
import { EditorSelection, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import {
  SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel,
  replaceAll, replaceNext, search, searchKeymap, searchPanelOpen, setSearchQuery,
} from "@codemirror/search";

/** Counting stops here, so that a one-letter query in a large file stays fast. */
export const MAX_COUNTED = 5000;
/** From this size on, counting again waits for a pause in the edits. */
const LARGE_DOC = 200_000;
const RECOUNT_DELAY_MS = 250;

const setReplaceShown = StateEffect.define<boolean>();

const replaceShown = StateField.define<boolean>({
  create: () => false,
  update(shown, tr) {
    for (const effect of tr.effects) if (effect.is(setReplaceShown)) shown = effect.value;
    return shown;
  },
});

interface Match { from: number; to: number }

/** All matches in document order, at most `MAX_COUNTED`. */
export function findMatches(state: EditorState, query: SearchQuery): Match[] {
  const matches: Match[] = [];
  if (!query.valid) return matches;
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done && matches.length < MAX_COUNTED; next = cursor.next()) {
    matches.push({ from: next.value.from, to: next.value.to });
  }
  return matches;
}

/** "3 of 12", or only the total when the selection is not on a match. */
export function describeMatches(state: EditorState, query: SearchQuery, matches: Match[]): string {
  if (!query.search) return "";
  if (!query.valid) return "Invalid expression";
  if (matches.length === 0) return "No results";
  const total = matches.length === MAX_COUNTED ? `${MAX_COUNTED}+` : String(matches.length);
  const { from, to } = state.selection.main;
  const index = matches.findIndex((m) => m.from === from && m.to === to);
  if (index >= 0) return `${index + 1} of ${total}`;
  return total === "1" ? "1 result" : `${total} results`;
}

const ICONS = {
  chevron: "m9 18 6-6-6-6",
  previous: "m5 12 7-7 7 7M12 19V5",
  next: "M12 5v14m7-7-7 7-7-7",
  close: "M18 6 6 18M6 6l12 12",
};

function icon(name: keyof typeof ICONS): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

function button(label: string, title: string, content: Node | string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.title = title;
  el.setAttribute("aria-label", label);
  el.append(content);
  el.addEventListener("click", () => {
    if (el.getAttribute("aria-disabled") !== "true") onClick();
  });
  return el;
}

function div(className: string, ...children: Node[]): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  el.append(...children);
  return el;
}

function field(label: string): HTMLInputElement {
  const el = document.createElement("input");
  el.type = "text";
  el.placeholder = label;
  el.setAttribute("aria-label", label);
  el.spellcheck = false;
  el.setAttribute("autocorrect", "off");
  el.setAttribute("autocapitalize", "off");
  return el;
}

class FindReplacePanel implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private query: SearchQuery;
  private matches: Match[];
  private readonly searchField = field("Find");
  private readonly replaceField = field("Replace with");
  private readonly caseToggle = this.toggle("Match case", "Aa", "Option+Cmd+C");
  private readonly wordToggle = this.toggle("Whole word", "W", "Option+Cmd+W");
  private readonly regexpToggle = this.toggle("Regular expression", ".*", "Option+Cmd+R");
  private readonly count = document.createElement("span");
  private readonly expand: HTMLButtonElement;
  private readonly searchBox: HTMLElement;
  /** Disabled while there is nothing to go to or to replace. */
  private readonly actions: HTMLButtonElement[];
  /** The last thing done in the bar was a replace, so undo is about the text
   * of the file and not about the text of a field. */
  private replaced = false;
  private recountTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    this.matches = findMatches(view.state, this.query);

    this.searchField.setAttribute("main-field", "true");
    this.searchField.addEventListener("input", () => this.commit());
    this.replaceField.addEventListener("input", () => this.commit());
    this.count.className = "cm-find-count";
    this.count.setAttribute("role", "status");

    this.expand = button("Toggle replace", "Show or hide replace (Cmd+R)", icon("chevron"), () => {
      const shown = !view.state.field(replaceShown);
      view.dispatch({ effects: setReplaceShown.of(shown) });
      (shown ? this.replaceField : this.searchField).focus();
    });
    this.expand.classList.add("cm-find-expand");

    const previous = button("Previous match", "Previous match (Shift+Enter)", icon("previous"), () => findPrevious(view));
    const next = button("Next match", "Next match (Enter)", icon("next"), () => findNext(view));
    const replace = button("Replace", "Replace this match (Enter)", "Replace", () => this.replace(replaceNext));
    const replaceEvery = button("Replace all", "Replace all matches (Cmd+Enter)", "Replace all", () => this.replace(replaceAll));
    const close = button("Close", "Close (Esc)", icon("close"), () => { closeSearchPanel(view); view.focus(); });
    close.classList.add("cm-find-close");
    this.actions = [previous, next, replace, replaceEvery];

    this.searchBox = div("cm-find-box", this.searchField, this.caseToggle, this.wordToggle, this.regexpToggle);
    this.dom = div("cm-find",
      this.expand,
      this.searchBox,
      div("cm-find-actions", this.count, previous, next),
      close,
      div("cm-find-box cm-find-replace", this.replaceField),
      div("cm-find-actions cm-find-replace", replace, replaceEvery),
    );
    this.dom.setAttribute("role", "search");
    this.dom.addEventListener("keydown", (e) => this.keydown(e));
    // Keeps the focus where it is. WebKit would move it to the page's body, out
    // of reach of the bar's and the editor's shortcuts.
    this.dom.addEventListener("mousedown", (e) => {
      if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
    });

    this.showQuery();
    this.render();
  }

  update(update: ViewUpdate) {
    const query = getSearchQuery(update.state);
    const queryChanged = !query.eq(this.query);
    if (queryChanged) {
      this.query = query;
      this.showQuery();
    }
    if (queryChanged || (update.docChanged && update.state.doc.length < LARGE_DOC)) {
      this.recount();
    } else if (update.docChanged) {
      this.matches = this.matches
        .map((m) => ({ from: update.changes.mapPos(m.from, 1), to: update.changes.mapPos(m.to, -1) }))
        .filter((m) => m.from < m.to);
      clearTimeout(this.recountTimer);
      this.recountTimer = setTimeout(() => { this.recount(); this.render(); }, RECOUNT_DELAY_MS);
    }
    this.render();
  }

  destroy() {
    clearTimeout(this.recountTimer);
  }

  private recount() {
    clearTimeout(this.recountTimer);
    this.matches = findMatches(this.view.state, this.query);
  }

  private replace(command: (view: EditorView) => boolean) {
    const before = this.view.state.doc;
    command(this.view);
    // A replace with no match selected only goes to the next one.
    const { state } = this.view;
    if (state.doc === before) return;
    this.replaced = true;
    // The new text stays selected when no match follows. Opening the bar again
    // would search for it.
    const { main } = state.selection;
    if (!isMatch(state, this.query, main)) this.view.dispatch({ selection: { anchor: main.to } });
    if (!this.view.dom.contains(this.view.root.activeElement)) this.replaceField.focus();
  }

  private toggle(label: string, text: string, shortcut: string): HTMLButtonElement {
    const el = button(label, `${label} (${shortcut})`, text, () => {
      el.setAttribute("aria-pressed", String(el.getAttribute("aria-pressed") !== "true"));
      this.commit();
      this.searchField.focus();
    });
    el.classList.add("cm-find-toggle");
    return el;
  }

  /** Writes the query into the controls. Not into a field that already has the
   * text, which would move its cursor. */
  private showQuery() {
    const { search, replace, caseSensitive, wholeWord, regexp } = this.query;
    if (this.searchField.value !== search) this.searchField.value = search;
    if (this.replaceField.value !== replace) this.replaceField.value = replace;
    this.caseToggle.setAttribute("aria-pressed", String(caseSensitive));
    this.wordToggle.setAttribute("aria-pressed", String(wholeWord));
    this.regexpToggle.setAttribute("aria-pressed", String(regexp));
  }

  private render() {
    const { state } = this.view;
    const shown = state.field(replaceShown);
    this.dom.classList.toggle("cm-find--replace", shown);
    this.expand.setAttribute("aria-expanded", String(shown));
    const text = describeMatches(state, this.query, this.matches);
    if (this.count.textContent !== text) this.count.textContent = text;
    const nothing = this.matches.length === 0;
    this.searchBox.classList.toggle("cm-find-box--empty", nothing && this.query.search !== "");
    // Not `disabled`, which would let a click through to the page.
    for (const action of this.actions) action.setAttribute("aria-disabled", String(nothing));
  }

  /** Applies the controls. When the search changes, goes to the first match at
   * or after the selection, so the text being typed is found as it grows. */
  private commit() {
    this.replaced = false;
    const isOn = (toggle: HTMLButtonElement) => toggle.getAttribute("aria-pressed") === "true";
    const query = new SearchQuery({
      search: this.searchField.value,
      replace: this.replaceField.value,
      caseSensitive: isOn(this.caseToggle),
      wholeWord: isOn(this.wordToggle),
      regexp: isOn(this.regexpToggle),
      literal: !isOn(this.regexpToggle),
    });
    if (query.eq(this.query)) return;
    const onlyReplaceChanged = new SearchQuery({ ...this.query, replace: query.replace }).eq(query);
    this.view.dispatch({ effects: setSearchQuery.of(query) });
    if (onlyReplaceChanged || this.matches.length === 0) return;

    const { state } = this.view;
    const next = query.getCursor(state, state.selection.main.from).next();
    const match = next.done ? this.matches[0] : next.value;
    const selection = EditorSelection.single(match.from, match.to);
    this.view.dispatch({ selection, effects: showMatch(selection.main), userEvent: "select.search" });
  }

  private keydown(e: KeyboardEvent) {
    // 229: the key that ends an IME composition, which WebKit sends after it.
    if (e.isComposing || e.keyCode === 229) return;
    if (this.runShortcut(e) || (e.key === "Escape" && closeSearchPanel(this.view))) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (runScopeHandlers(this.view, e, "search-panel")) {
      e.preventDefault();
      return;
    }
    const inSearch = e.target === this.searchField;
    const inReplace = e.target === this.replaceField;
    if (e.key === "Enter" && inSearch) {
      e.preventDefault();
      (e.shiftKey ? findPrevious : findNext)(this.view);
    } else if (e.key === "Enter" && inReplace) {
      e.preventDefault();
      this.replace(e.metaKey || e.ctrlKey ? replaceAll : replaceNext);
    } else if (e.key === "Tab" && !e.altKey && this.view.state.field(replaceShown) && (e.shiftKey ? inReplace : inSearch)) {
      // Between the two fields directly, not through the buttons of the first row.
      e.preventDefault();
      const target = inSearch ? this.replaceField : this.searchField;
      target.focus();
      target.select();
    }
  }

  private runShortcut(e: KeyboardEvent): boolean {
    if (!e.metaKey && !e.ctrlKey) return false;
    if (e.altKey) {
      const toggle = { KeyC: this.caseToggle, KeyW: this.wordToggle, KeyR: this.regexpToggle }[e.code];
      toggle?.click();
      return toggle !== undefined;
    }
    if (!this.replaced) return false;
    const key = e.key.toLowerCase();
    if (key === "z") return (e.shiftKey ? redo : undo)(this.view);
    return key === "y" && redo(this.view);
  }
}

/** Whether `range` is exactly one of the matches. */
function isMatch(state: EditorState, query: SearchQuery, range: Match): boolean {
  if (!query.valid || range.from === range.to) return false;
  const first = query.getCursor(state, range.from).next();
  return !first.done && first.value.from === range.from && first.value.to === range.to;
}

function showMatch(range: { from: number; to: number }) {
  return EditorView.scrollIntoView(EditorSelection.range(range.from, range.to), { y: "center" });
}

/** Opens the bar or moves the focus to it. CodeMirror searches for the selected
 * text and forgets the replacement; both only make sense for a new search. */
function openBar(view: EditorView, withReplace: boolean): boolean {
  const wasOpen = searchPanelOpen(view.state);
  if (withReplace || !wasOpen) view.dispatch({ effects: setReplaceShown.of(withReplace) });
  const bar = view.dom.querySelector(".cm-find");
  if (wasOpen && bar?.contains(view.root.activeElement)) {
    focusFindField(view);
    return true;
  }

  const before = getSearchQuery(view.state);
  openSearchPanel(view);
  const { from, to } = view.state.selection.main;
  // The field has a single line, so it cannot hold a selection of several.
  const isNewSearch = !isMatch(view.state, before, { from, to }) && !view.state.sliceDoc(from, to).includes("\n");
  const query = isNewSearch ? new SearchQuery({ ...getSearchQuery(view.state), replace: before.replace }) : before;
  view.dispatch({ effects: setSearchQuery.of(query) });
  focusFindField(view);
  return true;
}

function focusFindField(view: EditorView) {
  const input = view.dom.querySelector<HTMLInputElement>(".cm-find input");
  input?.focus();
  input?.select();
}

export const findReplaceKeymap: KeyBinding[] = [
  { key: "Mod-f", run: (view) => openBar(view, false), scope: "editor search-panel", preventDefault: true },
  { key: "Mod-r", run: (view) => openBar(view, true), scope: "editor search-panel", preventDefault: true },
  ...searchKeymap.filter((binding) => binding.key !== "Mod-f"),
];

/** Find and replace bar at the top of the editor. Use with `findReplaceKeymap`. */
export function findReplace(): Extension {
  return [
    replaceShown,
    // The Escape that closes the bar must not also leave the app's focus mode.
    EditorView.domEventObservers({
      keydown(e, view) {
        if (e.key === "Escape" && searchPanelOpen(view.state)) e.stopPropagation();
      },
    }),
    // Literal: "\theta" is the text of a command, not a tab and "heta".
    search({ top: true, literal: true, createPanel: (view) => new FindReplacePanel(view), scrollToMatch: showMatch }),
  ];
}
