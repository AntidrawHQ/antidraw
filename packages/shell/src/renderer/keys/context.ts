import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useInspectorStore } from "@/renderer/inspector/store";
import { useCommentStore, type CanvasTool } from "@/renderer/comments/store";

// What a binding's `when` sees, worked out when the key is pressed from what's
// true then: what has the focus, what the window shows, the tool that's on.
// Nothing is kept between presses, so nothing can fall out of step.
//
// The keys don't tell the workspace's parts apart: a key is the canvas's
// unless what it's pressed in uses it (a text field, a control, a dialog or
// menu), or handled it already (./dispatcher). Nothing focused, a button in
// the chat, the right panel's text: the canvas's keys work there, as they
// always have.

// What the window shows: a workspace, a published site (view-only, in the
// workspace's tab), or the dashboard over either.
export type Screen = "workspace" | "published" | "dashboard";

export type KeyContext = {
  screen: Screen;
  // A workspace is on screen: not under the dashboard, nor a published site in its place.
  workspaceVisible: boolean;
  // The focus is in a text field.
  typing: boolean;
  // The focus is in a dialog or menu: its keys are its (without Cmd, Ctrl or
  // Alt: Mod+C in the canvas's own menu copies the frames, as on main).
  inOverlay: boolean;
  // The focused control uses this key itself (Enter on a button, arrows in a toolbar).
  controlOwnsKey: boolean;
  // Cmd, Ctrl or Alt is held: not a key a menu or dialog uses (Mod+C, Mod+Z).
  modified: boolean;
  // Text is selected (a copy is of it).
  textSelected: boolean;
  tool: CanvasTool;
  // Pressed in a frame while a tool is on, and replayed on the canvas (inspector/bridge).
  fromFrame: boolean;
};

// On screen. checkVisibility where the browser has it (Chromium); else no
// ancestor is display: none or hidden (jsdom, in tests).
const shown = (el: Element) => {
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n.hasAttribute("hidden") || n.ownerDocument.defaultView?.getComputedStyle(n).display === "none") return false;
  }
  return true;
};

// The element a key goes to: where it was pressed, inside a shadow root too
// (event.target is only the root's host: the Code viewer's). A copy, cut or
// paste goes by the focus: Chromium fires those at the text caret, which a
// click on the chat's text leaves there after the focus has gone. Nothing
// when that's the page itself, or isn't on screen (a field left focused in a
// panel that was hidden). A field its own handler just removed (Esc closing
// the chats' search) is still what the key was pressed in.
const keyTarget = (event: Event, doc: Document): Element | null => {
  const t = event instanceof KeyboardEvent ? (event.composedPath()[0] ?? event.target) : doc.activeElement;
  if (!(t instanceof Element) || t === doc.body || t === doc.documentElement) return null;
  if (t.isConnected && !shown(t)) return null;
  return t;
};

// A tool used without the press taking the focus (a pick in a frame, a
// toolbar button that keeps it off itself): what the shell had focused (the
// chat's draft) lets go, or the tool's keys would be typed into it. A frame
// keeps its own.
export const letGoOfFocus = () => {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body && !(el instanceof HTMLIFrameElement)) el.blur();
};

// A press on the canvas takes the focus from anything outside it, as any
// press on the page does, also when what's pressed keeps the focus where it
// is: React Flow cancels the pointerdown of a Shift+click on a frame, and
// Chromium then neither moves the focus nor sends a mousedown, so this runs
// on pointerdown (keys/react's pressTakesFocus). What's focused in the canvas
// (the find card's field, a Design field) is left to the press, as is a press
// that's only the canvas's in React's tree (in a portal: a menu, a popover).
export const letGoOfFocusOutside = (canvas: Element, pressed: EventTarget) => {
  if (pressed instanceof Node && canvas.contains(pressed) && !canvas.contains(document.activeElement)) letGoOfFocus();
};

// Text is selected on the page: a range with text in it, or text selected in
// a shadow root (the Code viewer's), which Chromium has collapsed at its host.
// Not what's selected in a text field, which Chromium also has collapsed with
// its text, and keeps after the field lets go of the focus (a Design field
// that selected its value on focus, left with Enter).
export const hasSelectedText = (selection: Selection | null): boolean => {
  if (!selection || selection.toString().length === 0) return false;
  if (!selection.isCollapsed) return true;
  const at = selection.anchorNode?.childNodes[selection.anchorOffset];
  return at instanceof Element && !!at.shadowRoot;
};

const NOT_TEXT = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);

export const isTextField = (el: Element | null): boolean => {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !el.readOnly && !NOT_TEXT.has(el.type);
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLSelectElement) return true;
  const role = el.getAttribute("role");
  return role === "textbox" || role === "searchbox" || (el as HTMLElement).isContentEditable;
};

// Not a listbox: the Components list is one, always there, and uses only
// its own keys (controlOwnsKey); a popup's is in a dialog.
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"]';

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
  const selection = doc.getSelection();
  return {
    screen,
    workspaceVisible,
    typing: isTextField(el),
    inOverlay: !!el?.closest(OVERLAY),
    controlOwnsKey: event instanceof KeyboardEvent && controlOwnsKey(el, event),
    modified: event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey || event.altKey),
    textSelected: hasSelectedText(selection),
    tool: toolOn(),
    fromFrame,
  };
};
