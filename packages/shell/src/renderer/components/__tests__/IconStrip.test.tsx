// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TooltipProvider } from "@/renderer/components/ui/tooltip";
import { useWorkspaceStore, type PanelLayout } from "@/renderer/store/workspace";
import { IconStrip } from "../../IconStrip";
import { useAppKeys } from "@/renderer/keys/__tests__/app-keys";

useAppKeys();

// Mod+B is the chat, Mod+Shift+B the pages, and each has its button.
// jsdom's user agent isn't a Mac's, so Mod is Ctrl here.

let root: Root;
let host: HTMLElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.innerHTML = `<div id="root"></div><textarea></textarea>`;
  host = document.getElementById("root")!;
  root = createRoot(host);
  await act(async () =>
    root.render(
      <TooltipProvider>
        <IconStrip />
      </TooltipProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  useWorkspaceStore.setState({ sidePanels: { chat: true, pages: true }, panelLayout: "both", uiHidden: false });
});

const state = () => {
  const { chat, pages } = useWorkspaceStore.getState().sidePanels;
  return [chat && "chat", pages && "pages"].filter(Boolean).join(" + ") || "none";
};

const press = (init: KeyboardEventInit, target: Element = document.body) => {
  act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
  const keys = [init.metaKey && "Cmd", init.ctrlKey && "Ctrl", init.shiftKey && "Shift", init.key].filter(Boolean).join("+");
  return `${keys}${target === document.body ? "" : " in a text box"}: ${state()}`;
};

const pick = (index: number) => {
  act(() => host.querySelectorAll("button")[index]!.click());
  return `pick tab ${index}: ${state()}`;
};

const lay = (panelLayout: PanelLayout) => {
  act(() => useWorkspaceStore.getState().setPanelLayout(panelLayout));
  return `${panelLayout}: ${state()}`;
};

it("opens and closes each panel on its own, by its keys and its button", () => {
  expect([
    press({ key: "b", ctrlKey: true }),
    press({ key: "b", ctrlKey: true }, document.querySelector("textarea")!),
    press({ key: "b" }),
    press({ key: "b", metaKey: true }),
    press({ key: "B", ctrlKey: true, shiftKey: true }),
    press({ key: "B", ctrlKey: true, shiftKey: true }, document.querySelector("textarea")!),
    pick(0),
    pick(1),
    pick(0),
    pick(1),
  ]).toMatchInlineSnapshot(`
    [
      "Ctrl+b: pages",
      "Ctrl+b in a text box: chat + pages",
      "b: chat + pages",
      "Cmd+b: chat + pages",
      "Ctrl+Shift+B: chat",
      "Ctrl+Shift+B in a text box: chat + pages",
      "pick tab 0: pages",
      "pick tab 1: none",
      "pick tab 0: chat",
      "pick tab 1: chat + pages",
    ]
  `);
});

it("one at a time: opening one closes the other, and going back to both opens both", () => {
  expect([
    lay("one"),
    pick(1),
    pick(1),
    press({ key: "b", ctrlKey: true }),
    press({ key: "B", ctrlKey: true, shiftKey: true }),
    lay("one"),
    lay("both"),
    pick(0),
    // The pages were what was open.
    lay("one"),
    pick(1),
    lay("both"),
    pick(0),
    pick(1),
    lay("one"),
  ]).toMatchInlineSnapshot(`
    [
      "one: chat",
      "pick tab 1: pages",
      "pick tab 1: none",
      "Ctrl+b: chat",
      "Ctrl+Shift+B: pages",
      "one: pages",
      "both: chat + pages",
      "pick tab 0: pages",
      "one: pages",
      "pick tab 1: none",
      "both: chat + pages",
      "pick tab 0: pages",
      "pick tab 1: none",
      "one: none",
    ]
  `);
});

it("shows a conversation in the chat, in the pages' place when it's one at a time", () => {
  lay("one");
  pick(1);
  act(() => useWorkspaceStore.getState().setUiHidden(true));
  act(() => useWorkspaceStore.getState().showConversation("c"));
  expect([state(), useWorkspaceStore.getState().uiHidden]).toEqual(["chat", false]);
});

const chrome = () => {
  const s = useWorkspaceStore.getState();
  const strip = host.firstElementChild!.classList.contains("hidden") ? "strip hidden" : "strip shown";
  return `${s.uiHidden ? "UI hidden" : "UI shown"}, ${strip}, ${state()}`;
};

const key = (init: KeyboardEventInit, target: Element = document.body) => {
  act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
  const keys = [init.ctrlKey && "Ctrl", init.altKey && "Alt", init.shiftKey && "Shift", init.code].filter(Boolean).join("+");
  return `${keys}${target === document.body ? "" : " in a text box"}: ${chrome()}`;
};

it("hides all the chrome with Mod+\\ and shows it again as it was, and Mod+B brings it back", () => {
  const backslash = { key: "\\", code: "Backslash", ctrlKey: true };
  const b = { key: "b", code: "KeyB", ctrlKey: true };
  expect([
    key(backslash),
    key(backslash),
    // A panel folded before stays folded under it, and after.
    key(b),
    key(backslash),
    key(backslash),
    // Typing too.
    key(backslash, document.querySelector("textarea")!),
    // Mod+B, with it hidden: back, with the chat open.
    key(b),
    key({ ...backslash, shiftKey: true }),
  ]).toMatchInlineSnapshot(`
    [
      "Ctrl+Backslash: UI hidden, strip hidden, chat + pages",
      "Ctrl+Backslash: UI shown, strip shown, chat + pages",
      "Ctrl+KeyB: UI shown, strip shown, pages",
      "Ctrl+Backslash: UI hidden, strip hidden, pages",
      "Ctrl+Backslash: UI shown, strip shown, pages",
      "Ctrl+Backslash in a text box: UI hidden, strip hidden, pages",
      "Ctrl+KeyB: UI shown, strip shown, chat + pages",
      "Ctrl+Shift+Backslash: UI shown, strip shown, chat + pages",
    ]
  `);
});

it("toggles the chrome once for Mod+\\ held down, not again on each repeat", () => {
  const backslash = { key: "\\", code: "Backslash", ctrlKey: true };
  expect([key(backslash), key({ ...backslash, repeat: true }), key({ ...backslash, repeat: true })]).toMatchInlineSnapshot(`
    [
      "Ctrl+Backslash: UI hidden, strip hidden, chat + pages",
      "Ctrl+Backslash: UI hidden, strip hidden, chat + pages",
      "Ctrl+Backslash: UI hidden, strip hidden, chat + pages",
    ]
  `);
});
