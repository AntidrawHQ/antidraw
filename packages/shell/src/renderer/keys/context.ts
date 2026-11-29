import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useInspectorStore } from "@/renderer/inspector/store";
import { useCommentStore, type CanvasTool } from "@/renderer/comments/store";

// What a binding's `when` sees, worked out when the key is pressed from what's
// true then: where the focus is, what the window shows, the tool that's on.
// Nothing is kept between presses, so nothing can fall out of step.
//
// The workspace is in parts, each marked with data-key-region: the side panel
// (the chat, the components) and the right panel, inside the canvas's. The
// side and right panels can take the focus as a whole (tabIndex -1), so a
// press on their plain text puts it in them. The part in use is the one the
// focus is in. Anywhere else is the canvas: nothing focused, the titlebar, a
// menu's portal, a part that's hidden or gone, a field that let go.

export type Region = "canvas" | "side" | "panel";

// What the window shows: a workspace, a published site (view-only, in the
// workspace's tab), or the dashboard over either.
export type Screen = "workspace" | "published" | "dashboard";

export type KeyContext = {
  screen: Screen;
  // A workspace is on screen: not under the dashboard, nor a published site in its place.
  workspaceVisible: boolean;
  // The part of the workspace the focus is in.
  region: Region;
  // The workspace is on screen and the canvas is in use: its keys are its.
  onCanvas: boolean;
  // The focus is in a text field.
  typing: boolean;
  // The focus is in a dialog, menu or listbox: its keys are its.
  inOverlay: boolean;
  // The focused control uses this key itself (Enter on a button, arrows in a toolbar).
  controlOwnsKey: boolean;
  // Text is selected (a copy is of it).
  textSelected: boolean;
  tool: CanvasTool;
  // Pressed in a frame while a tool is on, and replayed on the canvas (inspector/bridge).
  fromFrame: boolean;
};

const REGION_ATTR = "data-key-region";

// On screen. checkVisibility where the browser has it (Chromium); else no
// ancestor is display: none or hidden (jsdom, in tests).
const shown = (el: Element) => {
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n.hasAttribute("hidden") || n.ownerDocument.defaultView?.getComputedStyle(n).display === "none") return false;
  }
  return true;
};

// The element a key goes to: its target, or what has the focus. Nothing when
// that's the page itself, or isn't on screen (a field left focused in a part
// that was hidden).
const keyTarget = (event: Event, doc: Document): Element | null => {
  const t = event.target instanceof Element ? event.target : doc.activeElement;
  if (!t || t === doc.body || t === doc.documentElement || !shown(t)) return null;
  return t;
};

// A tool used without the press taking the focus (a pick in a frame, a
// toolbar button that keeps it off itself): what the shell had focused lets
// go, so with nothing focused the canvas is in use. A frame keeps its own.
export const letGoOfFocus = () => {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body && !(el instanceof HTMLIFrameElement)) el.blur();
};

const FOCUSABLE = "button, input, textarea, select, a[href], [tabindex], [contenteditable]";
const scrolls = (el: Element) =>
  /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight;

// A press in a part that lands on nothing focusable: the scroller under it, if
// any, can take the focus for this press, so the browser focuses it rather than
// the part. Its keys scroll it then (↑ ↓ Space), which they wouldn't from the
// part around it. Found at the press, the chat's or a viewer's own (in a shadow
// root), with no list of them to keep.
export const focusScrollerOnPress = (event: MouseEvent, part: Element) => {
  for (const n of event.composedPath()) {
    if (n === part || !(n instanceof Element)) return;
    if (n.matches(FOCUSABLE)) return;
    if (scrolls(n)) {
      (n as HTMLElement).tabIndex = -1;
      return;
    }
  }
};

const partOf = (el: Element | null): Region =>
  (el?.closest(`[${REGION_ATTR}]`)?.getAttribute(REGION_ATTR) as Region | null | undefined) ?? "canvas";

const NOT_TEXT = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);

export const isTextField = (el: Element | null): boolean => {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !el.readOnly && !NOT_TEXT.has(el.type);
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLSelectElement) return true;
  const role = el.getAttribute("role");
  return role === "textbox" || role === "searchbox" || (el as HTMLElement).isContentEditable;
};

const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

// The keys a control uses itself, by its role (WAI-ARIA's keyboard patterns):
// activation for a button or a link, and moving about in a widget. Never a
// key with Cmd, Ctrl or Alt. A widget's keys are its own from any control in it.
const ACTIVATE = ["Enter", " "];
const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
const ownKeys = (el: Element, own: boolean): readonly string[] => {
  switch (el.getAttribute("role")) {
    case "button":
    case "tab":
    case "option":
    case "treeitem":
    case "menuitem":
    case "menuitemcheckbox":
    case "menuitemradio":
      return own ? ACTIVATE : [];
    case "link":
      return own ? ["Enter"] : [];
    case "checkbox":
    case "switch":
    case "radio":
      return own ? [" "] : [];
    case "menu":
    case "menubar":
    case "listbox":
    case "tree":
    case "grid":
    case "treegrid":
    case "combobox":
      return [...ARROWS, "Enter", " "];
    case "tablist":
    case "toolbar":
    case "radiogroup":
    case "slider":
    case "spinbutton":
      return ARROWS;
  }
  if (!own) return [];
  switch (el.localName) {
    case "button":
    case "summary":
      return ACTIVATE;
    case "a":
      return el.hasAttribute("href") ? ["Enter"] : [];
  }
  return [];
};

// An element can also name keys it handles itself, in data-owns-keys
// ("Escape"): the shared canvas's frame does, while it's interactive, as it
// can't import the shell's keys.
const OWNS_ATTR = "data-owns-keys";

export const controlOwnsKey = (el: Element | null, e: KeyboardEvent): boolean => {
  if (!el || e.ctrlKey || e.metaKey || e.altKey) return false;
  if ((e.key === "Enter" || e.key === " ") && e.shiftKey) return false;
  for (let n: Element | null = el; n && n !== el.ownerDocument.body; n = n.parentElement) {
    if (ownKeys(n, n === el).includes(e.key)) return true;
    if (n.getAttribute(OWNS_ATTR)?.split(" ").includes(e.key)) return true;
  }
  return false;
};

const toolOn = (): CanvasTool =>
  useInspectorStore.getState().active ? "inspect" : useCommentStore.getState().active ? "comment" : "pointer";

export const readContext = (event: Event, fromFrame = false): KeyContext => {
  const doc = (event.target instanceof Node && event.target.ownerDocument) || document;
  const el = fromFrame ? null : keyTarget(event, doc);
  const w = useWorkspaceStore.getState();
  const screen: Screen = w.dashboardShown ? "dashboard" : w.publishedSite ? "published" : "workspace";
  const workspaceVisible = screen === "workspace";
  const region = partOf(el);
  const selection = doc.getSelection();
  return {
    screen,
    workspaceVisible,
    region,
    onCanvas: workspaceVisible && region === "canvas",
    typing: isTextField(el),
    inOverlay: !!el?.closest(OVERLAY),
    controlOwnsKey: event instanceof KeyboardEvent && controlOwnsKey(el, event),
    textSelected: !!selection && !selection.isCollapsed && selection.toString().length > 0,
    tool: toolOn(),
    fromFrame,
  };
};
