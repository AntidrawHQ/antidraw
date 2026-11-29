// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import { getKeyLog, installKeys, markFromFrame, pushLayer, registerCommand, resetKeys } from "../dispatcher";
import { setRegion } from "../context";
import { registerAppCommands } from "../app-commands";
import type { CommandId } from "../keymap";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useInspectorStore } from "@/renderer/inspector/store";

// The app's keys over a window laid out as the app's: the side panel, the
// canvas, and a titlebar outside both. Each command records that it ran.

let uninstall = () => {};
let ran: string[] = [];

const command = (id: CommandId, result?: boolean) =>
  registerCommand(id, () => {
    ran.push(id);
    return result;
  });

beforeEach(() => {
  resetKeys("mac");
  setRegion("canvas");
  ran = [];
  document.body.innerHTML = `
    <header><button id="tab">Dashboard</button></header>
    <div data-key-region="side">
      <button id="row">A chat</button>
      <p id="transcript">Some text from the chat</p>
      <textarea id="composer"></textarea>
    </div>
    <div data-key-region="canvas">
      <div class="react-flow"><div id="frame" tabindex="0"></div></div>
      <div role="toolbar"><button id="tool">Code</button></div>
      <div role="menu" tabindex="-1"><div id="item" role="menuitem" tabindex="-1">Opus</div></div>
      <aside data-key-region="panel"><input id="width" /><button id="hide">Hide panel</button></aside>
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
  const target = document.activeElement ?? document.body;
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return getKeyLog().slice(before).find((e) => e.handledBy)?.handledBy ?? "page";
};

// A press: down and up. `hold` runs while it's down (the focus it moves).
const pressOn = (el: Element, hold?: () => void) => {
  el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  hold?.();
  el.dispatchEvent(new Event("pointerup", { bubbles: true }));
};

// Why each binding passed on the last key.
const skips = () => Object.fromEntries((getKeyLog().at(-1)?.tried ?? []).map((t) => [t.by, t.skipped ?? "ran"]));

it("leaves the canvas's keys alone in the chat: on a focused row, or after a press on its text", () => {
  pressOn($("row"));
  const onRow = press("Backspace", {}, $("row"));
  $("row").blur();
  pressOn($("transcript"));
  const onText = press("a", { metaKey: true });
  pressOn($("frame"));
  const backOnCanvas = press("Backspace", {}, $("frame"));
  expect({ onRow, onText, backOnCanvas }).toEqual({ onRow: "page", onText: "page", backOnCanvas: "canvas.delete" });
});

it("has the canvas's keys from the start, and again back from the dashboard, wherever the titlebar left the focus", () => {
  const atStart = press("Backspace");
  const onTab = press("Backspace", {}, $("tab"));
  useWorkspaceStore.setState({ dashboardShown: true });
  const underDashboard = press("Backspace");
  useWorkspaceStore.setState({ dashboardShown: false });
  const back = press("Backspace");
  expect({ atStart, onTab, underDashboard, back }).toEqual({
    atStart: "canvas.delete",
    onTab: "page",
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
  // All on the canvas, so that only the rule under test turns each key away.
  const typing = press("Backspace", {}, $("width"));
  const typingWhy = skips()["canvas.delete"];
  const typingModB = press("b", { metaKey: true }, $("width"));
  const inMenu = press("a", { metaKey: true }, $("item"));
  const inMenuWhy = skips()["canvas.selectAll"];
  useInspectorStore.setState({ active: true });
  const onToolbar = press("Enter", {}, $("tool"));
  const onToolbarWhy = skips()["inspect.tag"];
  expect({ typing, typingWhy, typingModB, inMenu, inMenuWhy, onToolbar, onToolbarWhy }).toEqual({
    typing: "page",
    typingWhy: "typing",
    typingModB: "panels.toggleSide",
    inMenu: "page",
    inMenuWhy: "in a dialog or menu",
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
  pressOn($("transcript"));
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
          { by: "canvas.deselect", skipped: "when" },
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
  const off = registerAppCommands();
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

it("has the canvas in use again once the part in use is gone: the right panel hidden, the UI hidden, the side panel closed", () => {
  pressOn($("hide"), () => $("hide").focus());
  document.querySelector("aside")!.remove();
  const panelHidden = press("Backspace");
  pressOn($("composer"), () => $("composer").focus());
  useWorkspaceStore.setState({ uiHidden: true });
  const uiHidden = press("Backspace");
  const composerLetGo = document.activeElement !== $("composer");
  useWorkspaceStore.setState({ uiHidden: false });
  pressOn($("composer"), () => $("composer").focus());
  useWorkspaceStore.setState({ sidePanelOpen: false });
  const sideClosed = press("Backspace");
  expect({ panelHidden, uiHidden, composerLetGo, sideClosed }).toEqual({
    panelHidden: "canvas.delete",
    uiHidden: "canvas.delete",
    composerLetGo: true,
    sideClosed: "canvas.delete",
  });
});

it("has the canvas in use again when a field lets go of the focus by a key, not when a press elsewhere takes it", () => {
  pressOn($("width"), () => $("width").focus());
  // Enter in a Design field blurs it.
  $("width").blur();
  const fieldLetGo = press("Backspace");
  pressOn($("composer"), () => $("composer").focus());
  // A press on the chat's text takes the focus from the composer.
  pressOn($("transcript"), () => $("composer").blur());
  const pressedInChat = press("Backspace");
  expect({ fieldLetGo, pressedInChat }).toEqual({ fieldLetGo: "canvas.delete", pressedInChat: "page" });
});

it("runs the tools' keys before the canvas's own handlers, which would take arrows to move a frame", () => {
  command("inspect.parent");
  useInspectorStore.setState({ active: true });
  // As React Flow's node: an arrow moves it, and the key is handled.
  $("frame").addEventListener("keydown", (e) => e.preventDefault());
  expect(press("ArrowUp", {}, $("frame"))).toBe("inspect.parent");
});

it("leaves Mod+B and Mod+\\ to the page in a window with no workspace (login, onboarding, a frame's own window)", () => {
  resetKeys("mac");
  const off = registerAppCommands();
  try {
    document.querySelector('[data-key-region="side"]')!.remove();
    const taken = [press("b", { metaKey: true }), press("\\", { code: "Backslash", metaKey: true })];
    expect({ taken, store: { uiHidden: useWorkspaceStore.getState().uiHidden, side: useWorkspaceStore.getState().sidePanelOpen } }).toEqual({
      taken: ["page", "page"],
      store: { uiHidden: false, side: true },
    });
  } finally {
    off();
  }
});
