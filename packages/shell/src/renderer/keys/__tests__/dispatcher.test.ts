// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getKeyLog, installKeys, markFromFrame, pushLayer, registerCommand, resetKeys } from "../dispatcher";
import { toggleAll } from "../WorkspaceKeys";
import type { CommandId } from "../keymap";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useInspectorStore } from "@/renderer/inspector/store";

// The app's keys over a window laid out as the app's: the side panel, the
// canvas with the right panel beside it, and a titlebar. Each command records
// that it ran.

let uninstall = () => {};
let ran: string[] = [];

const command = (id: CommandId, result?: boolean) =>
  registerCommand(id, () => {
    ran.push(id);
    return result;
  });

beforeEach(() => {
  resetKeys("mac");
  ran = [];
  document.body.innerHTML = `
    <header><button id="tab">Dashboard</button></header>
    <div id="side">
      <button id="row">A chat</button>
      <p id="transcript">Some text from the chat</p>
      <textarea id="composer"></textarea>
    </div>
    <div id="canvas">
      <div class="react-flow"><div id="frame" tabindex="0"></div></div>
      <div role="toolbar"><button id="tool">Code</button></div>
      <div role="menu" tabindex="-1"><div id="item" role="menuitem" tabindex="-1">Opus</div></div>
      <aside><input id="width" /><button id="hide">Hide panel</button></aside>
    </div>`;
  uninstall = installKeys();
  for (const id of ["canvas.delete", "canvas.selectAll", "canvas.deselect", "tool.pointer", "inspect.escape", "panels.toggleSide"] as const) {
    command(id);
  }
});

afterEach(() => {
  uninstall();
  useInspectorStore.setState({ active: false });
  useWorkspaceStore.setState({ dashboardShown: false, uiHidden: false, sidePanelOpen: true });
});

const $ = (id: string) => document.getElementById(id)!;

// Presses a key where the focus is (focusing `on` first), as a browser would:
// says which layer or command handled it, or "page" if none did.
const press = (key: string, init: KeyboardEventInit = {}, on?: HTMLElement) => {
  on?.focus();
  const before = getKeyLog().length;
  const focused = document.activeElement;
  const target = focused?.isConnected ? focused : document.body;
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return getKeyLog().slice(before).find((e) => e.handledBy)?.handledBy ?? "page";
};

// A press, and the focus as a browser moves it for one: to the element if it
// can take it, else to the nearest ancestor that can, else to nothing.
const pressOn = (el: Element) => {
  const to = el.closest<HTMLElement>("button, input, textarea, select, a[href], [tabindex]");
  if (to) to.focus();
  else (document.activeElement as HTMLElement | null)?.blur();
};

// Why each binding passed on the last key.
const skips = () => Object.fromEntries((getKeyLog().at(-1)?.tried ?? []).map((t) => [t.by, t.skipped ?? "ran"]));

it("has the canvas's keys wherever nothing there uses them: a chat row, after a press on the chat's text", () => {
  pressOn($("row"));
  const onRow = press("Backspace", {}, $("row"));
  pressOn($("transcript"));
  const afterText = press("a", { metaKey: true });
  pressOn($("hide"));
  const onPanelButton = press("Backspace", {}, $("hide"));
  expect({ onRow, afterText, onPanelButton }).toEqual({
    onRow: "canvas.delete",
    afterText: "canvas.selectAll",
    onPanelButton: "canvas.delete",
  });
});

it("has the canvas's keys from the start, with the focus in the titlebar, and again back from the dashboard", () => {
  const atStart = press("Backspace");
  const onTab = press("Backspace", {}, $("tab"));
  useWorkspaceStore.setState({ dashboardShown: true });
  const underDashboard = press("Backspace");
  useWorkspaceStore.setState({ dashboardShown: false });
  const back = press("Backspace");
  expect({ atStart, onTab, underDashboard, back }).toEqual({
    atStart: "canvas.delete",
    // The Publish button, say, that a closing panel gives the focus back to.
    onTab: "canvas.delete",
    underDashboard: "page",
    back: "canvas.delete",
  });
});

it("gives a key pressed in a frame only to the tools", () => {
  useInspectorStore.setState({ active: true });
  const fromFrame = (key: string) => {
    const before = getKeyLog().length;
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    markFromFrame(event);
    document.querySelector(".react-flow")!.dispatchEvent(event);
    return getKeyLog().slice(before).find((e) => e.handledBy)?.handledBy ?? "page";
  };
  expect([fromFrame("Backspace"), fromFrame("Escape"), fromFrame("v")]).toEqual(["page", "inspect.escape", "tool.pointer"]);
});

it("tries the open layers first, the newest first, and passes on what one declines", () => {
  const closeMenu = pushLayer("menu", { Escape: () => void ran.push("menu") });
  const closePopover = pushLayer("popover", { Escape: () => void ran.push("popover") });
  const newest = press("Escape");
  const closeOver = pushLayer("over-menu", { Escape: () => false });
  const declined = press("Escape");
  closeOver();
  closePopover();
  closeMenu();
  const without = press("Escape");
  expect({ newest, declined, without, ran }).toEqual({
    newest: "layer:popover",
    declined: "layer:popover",
    without: "canvas.deselect",
    ran: ["popover", "popover", "canvas.deselect"],
  });
});

it("leaves a key to a text field, a menu, and a control that uses it, but not Mod+B", () => {
  command("inspect.tag");
  const typing = press("Backspace", {}, $("width"));
  const typingWhy = skips()["canvas.delete"];
  const typingModB = press("b", { metaKey: true }, $("width"));
  const inMenu = press("Backspace", {}, $("item"));
  const inMenuWhy = skips()["canvas.delete"];
  const inMenuModB = press("b", { metaKey: true }, $("item"));
  useInspectorStore.setState({ active: true });
  const onToolbar = press("Enter", {}, $("tool"));
  const onToolbarWhy = skips()["inspect.tag"];
  expect({ typing, typingWhy, typingModB, inMenu, inMenuWhy, inMenuModB, onToolbar, onToolbarWhy }).toEqual({
    typing: "page",
    typingWhy: "typing",
    typingModB: "panels.toggleSide",
    inMenu: "page",
    inMenuWhy: "in a dialog or menu",
    inMenuModB: "panels.toggleSide",
    onToolbar: "page",
    onToolbarWhy: "the focused control uses it",
  });
});

it("leaves a key to an element that names it its own (an interactive frame's Escape)", () => {
  $("frame").setAttribute("data-owns-keys", "Escape");
  expect([press("Escape", {}, $("frame")), press("Backspace", {}, $("frame"))]).toEqual(["page", "canvas.delete"]);
});

it("passes a key on when its command has nothing to act on, and logs why each binding passed", () => {
  resetKeys("mac");
  command("canvas.selectAll", false);
  const handled = press("a", { metaKey: true });
  press("Escape");
  expect({ handled, log: getKeyLog().map((e) => ({ input: e.input, handledBy: e.handledBy, tried: e.tried })) }).toEqual({
    handled: "page",
    log: [
      { input: "Meta+a", handledBy: null, tried: [{ by: "canvas.selectAll", skipped: "declined" }] },
      {
        input: "Escape",
        handledBy: null,
        tried: [
          { by: "comment.escape", skipped: "when" },
          { by: "inspect.escape", skipped: "when" },
          { by: "canvas.deselect", skipped: "not registered" },
        ],
      },
    ],
  });
});

it("matches ⌥⌘B by its key on macOS, where Option makes B ∫", () => {
  command("panels.toggleRight");
  expect(press("∫", { code: "KeyB", metaKey: true, altKey: true })).toBe("panels.toggleRight");
});

it("leaves a copy to the page when text is selected, and takes it when frames are", () => {
  command("canvas.copy");
  const copy = () => {
    const event = new Event("copy", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented ? "canvas.copy" : "page";
  };
  const frames = copy();
  const range = document.createRange();
  range.selectNodeContents($("transcript"));
  // addRange does nothing while the selection has a range (a focus left one).
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const text = copy();
  document.getSelection()!.removeAllRanges();
  expect({ frames, text }).toEqual({ frames: "canvas.copy", text: "page" });
});

it("gives ⌘F to the dashboard's search while it's up, and to the canvas's find otherwise, typing or not", () => {
  command("dashboard.find");
  command("canvas.find");
  const onCanvas = press("f", { metaKey: true });
  const typing = press("f", { metaKey: true }, $("composer"));
  useWorkspaceStore.setState({ dashboardShown: true });
  const onDashboard = press("f", { metaKey: true });
  expect({ onCanvas, typing, onDashboard }).toEqual({
    onCanvas: "canvas.find",
    typing: "canvas.find",
    onDashboard: "dashboard.find",
  });
});

it("hides the UI once for ⌘\\ held down, by the key wherever the layout puts \\", () => {
  resetKeys("mac");
  const off = registerCommand("panels.toggleAll", toggleAll);
  try {
    useWorkspaceStore.setState({ uiHidden: false });
    const taken = [
      press("\\", { code: "Backslash", metaKey: true }),
      press("\\", { code: "Backslash", metaKey: true, repeat: true }),
      press("#", { code: "Backslash", metaKey: true, repeat: true }),
    ];
    expect({ taken, hidden: useWorkspaceStore.getState().uiHidden }).toEqual({
      taken: ["panels.toggleAll", "panels.toggleAll", "panels.toggleAll"],
      hidden: true,
    });
  } finally {
    off();
    useWorkspaceStore.setState({ uiHidden: false });
  }
});

it("leaves the workspace's keys alone while a published site fills the tab", () => {
  useWorkspaceStore.setState({ publishedSite: { id: "s" } as never });
  try {
    expect([press("Backspace"), press("b", { metaKey: true })]).toEqual(["page", "page"]);
  } finally {
    useWorkspaceStore.setState({ publishedSite: null });
  }
});

it("has the canvas's keys when the focused field is hidden: Mod+B or Mod+\\ with the chat's draft focused", () => {
  pressOn($("composer"));
  const typing = press("Backspace");
  // As Mod+B or Mod+\ hide it (display: none), with the composer still focused.
  $("side").hidden = true;
  const hidden = press("Backspace");
  expect({ typing, hidden }).toEqual({ typing: "page", hidden: "canvas.delete" });
});

it("judges a copy or a paste by the focus, not by the caret a press on the chat's text leaves", () => {
  command("canvas.copy");
  command("canvas.paste");
  const clipboard = (type: string) => {
    // Chromium fires it at the caret's element: the chat's text.
    const event = new Event(type, { bubbles: true, cancelable: true });
    $("transcript").dispatchEvent(event);
    return event.defaultPrevented ? `canvas.${type}` : "page";
  };
  const caret = document.createRange();
  caret.setStart($("transcript").firstChild!, 3);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(caret);
  const nothingFocused = [clipboard("copy"), clipboard("paste")];
  pressOn($("composer"));
  const typing = [clipboard("copy"), clipboard("paste")];
  document.getSelection()!.removeAllRanges();
  expect({ nothingFocused, typing }).toEqual({
    nothingFocused: ["canvas.copy", "canvas.paste"],
    typing: ["page", "page"],
  });
});

it("runs an open layer before the page's own handlers, which leave a handled key alone (the find card's Escape)", () => {
  const closed: string[] = [];
  // As the find card's field: its Escape closes it, unless something took the key first.
  $("width").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) closed.push("find");
  });
  const off = pushLayer("popover", { Escape: () => void closed.push("popover") }, { whileTyping: true });
  const first = press("Escape", {}, $("width"));
  off();
  press("Escape", {}, $("width"));
  expect({ first, closed }).toEqual({ first: "layer:popover", closed: ["popover", "find"] });
});

it("runs the tools' keys on the frames before the canvas's own handlers, which would take arrows to move a frame", () => {
  command("inspect.parent");
  useInspectorStore.setState({ active: true });
  // As React Flow's node: an arrow moves it, whether or not it was handled.
  let moved = false;
  $("frame").addEventListener("keydown", (e) => {
    moved = true;
    e.preventDefault();
  });
  expect({ by: press("ArrowUp", {}, $("frame")), moved }).toEqual({ by: "inspect.parent", moved: false });
});

it("leaves a key to what it's pressed in when that handles it: the Design panel's select, the question card", () => {
  command("inspect.child");
  command("inspect.tag");
  useInspectorStore.setState({ active: true });
  // As the Design panel's select: its own arrows step its value.
  $("hide").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") e.preventDefault();
  });
  const handled = press("ArrowDown", {}, $("hide"));
  const why = skips()["inspect.child"];
  const notHandled = press("ArrowDown", {}, $("row"));
  // As the question card's option (role=radio): its Enter moves the card on.
  $("row").setAttribute("role", "radio");
  $("row").addEventListener("keydown", (e) => {
    if (e.key === "Enter") e.preventDefault();
  });
  const card = press("Enter", {}, $("row"));
  expect({ handled, why, notHandled, card }).toEqual({
    handled: "page",
    why: "already handled",
    notHandled: "inspect.child",
    card: "page",
  });
});

it("has the canvas's keys in the Components list, which keeps only its own (a listbox isn't a menu)", () => {
  command("inspect.child");
  $("side").insertAdjacentHTML("beforeend", `<div id="components" role="listbox" tabindex="-1"><div role="option">Button</div></div>`);
  const backspace = press("Backspace", {}, $("components"));
  const undoAll = press("a", { metaKey: true }, $("components"));
  useInspectorStore.setState({ active: true });
  const arrow = press("ArrowDown", {}, $("components"));
  expect({ backspace, undoAll, arrow }).toEqual({ backspace: "canvas.delete", undoAll: "canvas.selectAll", arrow: "page" });
});

it("leaves a key to the field it was pressed in when that field's own handler removes it (Esc closing the chats' search)", () => {
  const field = $("composer");
  // As Chromium: an element out of the page isn't visible.
  field.checkVisibility = () => field.isConnected;
  field.addEventListener("keydown", (e) => {
    if (e.key === "Escape") field.remove();
  });
  expect({ by: press("Escape", {}, $("composer")), ran }).toEqual({ by: "page", ran: [] });
});

it("knows a key typed in a field inside a shadow root (the Code viewer's) is typing", () => {
  const host = document.createElement("div");
  $("canvas").append(host);
  const field = document.createElement("input");
  host.attachShadow({ mode: "open" }).append(field);
  field.focus();
  const event = new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true, composed: true });
  field.dispatchEvent(event);
  expect({ prevented: event.defaultPrevented, why: skips()["canvas.delete"] }).toEqual({ prevented: false, why: "typing" });
});

it("leaves a copy to the page with text selected in a shadow root, which Chromium reports as collapsed", () => {
  command("canvas.copy");
  const host = document.createElement("div");
  host.attachShadow({ mode: "open" }).append("const a = 1");
  $("canvas").append(host);
  const at = { isCollapsed: true, anchorNode: $("canvas"), anchorOffset: [...$("canvas").childNodes].indexOf(host), toString: () => "const a = 1" };
  const selection = vi.spyOn(document, "getSelection").mockReturnValue(at as unknown as Selection);
  const event = new Event("copy", { bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  selection.mockRestore();
  expect(event.defaultPrevented).toBe(false);
});

it("leaves Mod+B and Mod+\\ to the page where no workspace view registered them (login, onboarding, a frame's own window)", () => {
  // Nothing registered: as before App mounts WorkspaceKeys.
  resetKeys("mac");
  const taken = [press("b", { metaKey: true }), press("\\", { code: "Backslash", metaKey: true })];
  const why = skips();
  expect({ taken, why }).toEqual({ taken: ["page", "page"], why: { "panels.toggleAll": "not registered" } });
});

it("leaves the chat's input every key it types and edits with: cut, copy, paste, undo, select all, delete", () => {
  for (const id of ["canvas.copy", "canvas.cut", "canvas.paste", "canvas.undo"] as const) command(id);
  pressOn($("composer"));
  const keys = [
    press("Backspace"),
    press("a", { metaKey: true }),
    press("z", { metaKey: true }),
    press("v"),
  ];
  // With some of its text selected, as for a cut.
  const field = $("composer") as HTMLTextAreaElement;
  field.value = "make the hero bigger";
  field.setSelectionRange(5, 9);
  const clipboard = ["copy", "cut", "paste"].map((type) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    return event.defaultPrevented ? `canvas.${type}` : "page";
  });
  expect({ keys, clipboard, ran }).toEqual({
    keys: ["page", "page", "page", "page"],
    clipboard: ["page", "page", "page"],
    ran: [],
  });
});

it("in a menu, leaves it its bare keys but not Mod+C, Mod+D or Mod+Z (the canvas's own right-click menu)", () => {
  for (const id of ["canvas.copy", "canvas.duplicate", "canvas.undo"] as const) command(id);
  pressOn($("item"));
  const bare = press("Backspace", {}, $("item"));
  const duplicate = press("d", { metaKey: true }, $("item"));
  const undo = press("z", { metaKey: true }, $("item"));
  const event = new Event("copy", { bubbles: true, cancelable: true });
  $("item").dispatchEvent(event);
  expect({ bare, duplicate, undo, copy: event.defaultPrevented }).toEqual({
    bare: "page",
    duplicate: "canvas.duplicate",
    undo: "canvas.undo",
    copy: true,
  });
});

it("copies the frames after a field that selected its value let go of the focus (Chromium keeps that selection, collapsed)", () => {
  command("canvas.copy");
  // As Chromium reports a text field's selection: collapsed at the field, with its text.
  const field = $("width");
  const at = { isCollapsed: true, anchorNode: field.parentNode, anchorOffset: [...field.parentNode!.childNodes].indexOf(field), toString: () => "120" };
  const selection = vi.spyOn(document, "getSelection").mockReturnValue(at as unknown as Selection);
  const event = new Event("copy", { bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  selection.mockRestore();
  expect(event.defaultPrevented).toBe(true);
});

it("walks the inspector with Shift held too, and stops it with Shift+Esc, as on main", () => {
  command("inspect.parent");
  useInspectorStore.setState({ active: true });
  expect([press("ArrowUp", { shiftKey: true }), press("Escape", { shiftKey: true })]).toEqual(["inspect.parent", "inspect.escape"]);
});
