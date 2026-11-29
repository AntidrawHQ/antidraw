import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useInspectorStore } from "@/renderer/inspector/store";
import { useCommentStore, type CanvasTool } from "@/renderer/comments/store";

// What a binding's `when` sees: where the user is in the window, and what's on.
//
// The workspace is in parts, each marked with data-key-region: the canvas,
// the side panel (the chat, the components) and the right panel. The part the
// user last pressed or focused is the one in use, and the canvas from the start.
// A press outside them (the titlebar, a menu's portal) leaves it as it was.
// The canvas is in use again when the part in use goes (the right panel
// hidden, the UI hidden), or a field in it lets go of the focus by a key
// (Enter in a Design field) rather than a press elsewhere.

export type Region = "canvas" | "side" | "panel";

// What the window shows: a workspace, a published site (view-only, in the
// workspace's tab), or the dashboard over either.
export type Screen = "workspace" | "published" | "dashboard";

export type KeyContext = {
  screen: Screen;
  // A workspace is on screen: not under the dashboard, nor a published site in its place.
  workspaceVisible: boolean;
  // The part of the workspace in use.
  region: Region;
  // Where the focus is: a part, nothing (the body), or somewhere else (the titlebar).
  focusIn: Region | "none" | "elsewhere";
  // The canvas is in use, and the focus isn't somewhere else: its keys are its.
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

let region: Region = "canvas";

export const getRegion = () => region;
export const setRegion = (next: Region) => {
  region = next;
};

const regionShown = (doc: Document, r: Region) =>
  r === "canvas" || (!useWorkspaceStore.getState().uiHidden && !!doc.querySelector(`[${REGION_ATTR}="${r}"]`));

// The part in use, or the canvas once it's gone.
const inUse = (doc: Document): Region => {
  if (!regionShown(doc, region)) region = "canvas";
  return region;
};

// Whether the workspace's side panel is in this window: not on the login or
// onboarding pages, nor in a frame's own window (PreviewWindow).
export const workspaceMounted = (doc: Document = document) => !!doc.querySelector(`[${REGION_ATTR}="side"]`);

const regionOf = (node: EventTarget | null): Region | null => {
  const el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return (el?.closest(`[${REGION_ATTR}]`)?.getAttribute(REGION_ATTR) as Region | undefined) ?? null;
};

const focused = (doc: Document) => {
  const el = doc.activeElement;
  return el && el !== doc.body && el !== doc.documentElement ? el : null;
};

// Follows the user from part to part. Back on the workspace (from the
// dashboard, or another workspace), the canvas is in use again, and the
// focus leaves the titlebar or dashboard control that took it there.
export const trackRegions = (doc: Document = document) => {
  // Between a press and its release: a focus let go then is the press's.
  let pressing = false;
  const follow = (e: Event) => {
    const r = regionOf(e.target);
    if (r) region = r;
  };
  const down = (e: Event) => {
    pressing = true;
    follow(e);
  };
  const up = () => {
    pressing = false;
  };
  // Focus let go to nothing, not by a press: a field blurred by its own key
  // (Enter in a Design field), the window left. Back in the window, the
  // field's focus comes back with its part.
  const out = (e: FocusEvent) => {
    if (pressing || e.relatedTarget) return;
    const r = regionOf(e.target);
    if (r && r === region) region = "canvas";
  };
  doc.addEventListener("pointerdown", down, true);
  doc.addEventListener("pointerup", up, true);
  doc.addEventListener("pointercancel", up, true);
  doc.addEventListener("focusin", follow, true);
  doc.addEventListener("focusout", out, true);
  const unsubscribe = useWorkspaceStore.subscribe((s, prev) => {
    const back = (prev.dashboardShown && !s.dashboardShown) || s.activeWorkspaceId !== prev.activeWorkspaceId;
    if (back) {
      region = "canvas";
      const el = focused(doc);
      if (el instanceof HTMLElement && !regionOf(el)) el.blur();
      return;
    }
    // Parts hidden (Mod+\ all but the canvas, Mod+B the side panel): the
    // canvas is in use, and a field in them, still focused while hidden,
    // lets go of the keys.
    const gone: Region[] = s.uiHidden && !prev.uiHidden ? ["side", "panel"] : !s.sidePanelOpen && prev.sidePanelOpen ? ["side"] : [];
    if (gone.length === 0) return;
    if (gone.includes(region)) region = "canvas";
    const el = focused(doc);
    const r = el && regionOf(el);
    if (el instanceof HTMLElement && r && gone.includes(r)) el.blur();
  });
  return () => {
    doc.removeEventListener("pointerdown", down, true);
    doc.removeEventListener("pointerup", up, true);
    doc.removeEventListener("pointercancel", up, true);
    doc.removeEventListener("focusin", follow, true);
    doc.removeEventListener("focusout", out, true);
    unsubscribe();
  };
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
  // A key event is the focused element's: its target (the body when nothing is).
  const target = event.target instanceof Element && event.target !== doc.body && event.target !== doc.documentElement ? event.target : null;
  const el = target ?? focused(doc);
  const w = useWorkspaceStore.getState();
  const screen: Screen = w.dashboardShown ? "dashboard" : w.publishedSite ? "published" : "workspace";
  const workspaceVisible = screen === "workspace";
  const focusIn = el ? (regionOf(el) ?? "elsewhere") : "none";
  const selection = doc.getSelection();
  const region = inUse(doc);
  return {
    screen,
    workspaceVisible,
    region,
    focusIn,
    onCanvas: workspaceVisible && (fromFrame || (region === "canvas" && (focusIn === "canvas" || focusIn === "none"))),
    typing: !fromFrame && isTextField(el),
    inOverlay: !fromFrame && !!el?.closest(OVERLAY),
    controlOwnsKey: !fromFrame && event instanceof KeyboardEvent && controlOwnsKey(el, event),
    textSelected: !!selection && !selection.isCollapsed && selection.toString().length > 0,
    tool: toolOn(),
    fromFrame,
  };
};
