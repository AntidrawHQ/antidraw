// @vitest-environment jsdom
import fc from "fast-check";
import { afterAll, beforeAll, expect, test } from "vitest";
import { getKeyLog, installKeys, pushLayer, registerCommand, resetKeys } from "../dispatcher";
import { COMMANDS, type CommandId } from "../keymap";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useInspectorStore } from "@/renderer/inspector/store";
import { useCommentStore } from "@/renderer/comments/store";

// The keys for any focus, tool, screen and key. A key's outcome is worked out
// from what's true when it's pressed (keys/context), so whatever was pressed
// before, it's the same; a text field and a menu keep their keys, and
// Backspace and the keys a control uses natively (Enter, Space, the arrows)
// are never taken;
// nothing in the workspace acts with no workspace on screen; and one thing at
// most handles a key, the one the log says did.

// Where the focus can be, laid out as the app's window.
const SPOTS = ["none", "composer", "row", "frame", "tool", "slider", "menuItem", "dialogField", "dialogButton", "find", "hiddenField"] as const;
type Spot = (typeof SPOTS)[number];
const TEXT_FIELDS: readonly Spot[] = ["composer", "dialogField", "find"];
const OVERLAID: readonly Spot[] = ["menuItem", "dialogField", "dialogButton"];

const KEYS = [
  { key: "Backspace" },
  { key: "Delete" },
  { key: "Escape" },
  { key: "Enter" },
  { key: "Tab" },
  { key: "Tab", shiftKey: true },
  { key: "ArrowUp" },
  { key: "ArrowLeft" },
  { key: " " },
  { key: "i" },
  { key: "c" },
  { key: "v" },
  { key: "x" },
  { key: "a", metaKey: true },
  { key: "d", metaKey: true },
  { key: "z", metaKey: true },
  { key: "z", metaKey: true, shiftKey: true },
  { key: "b", metaKey: true },
  { key: "∫", code: "KeyB", metaKey: true, altKey: true },
  { key: "\\", code: "Backslash", metaKey: true },
  { key: "f", metaKey: true },
] as const satisfies readonly KeyboardEventInit[];
type Key = (typeof KEYS)[number];

const state = fc.record({
  focus: fc.constantFrom(...SPOTS),
  tool: fc.constantFrom("pointer", "inspect", "comment"),
  screen: fc.constantFrom("workspace", "dashboard", "published"),
  textSelected: fc.boolean(),
});
type State = typeof state extends fc.Arbitrary<infer T> ? T : never;
const key = fc.constantFrom(...KEYS);
const step = fc.record({ state, key });

const $ = (id: string) => document.getElementById(id)!;

let uninstall = () => {};

// Every command registered, each taking every key it's given: what runs is
// down to the rules alone.
const install = () => {
  uninstall();
  resetKeys("mac");
  const off = [installKeys(), ...(Object.keys(COMMANDS) as CommandId[]).map((id) => registerCommand(id, () => {}))];
  uninstall = () => off.forEach((f) => f());
};

beforeAll(() => {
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
      <div role="slider" id="slider" tabindex="0"></div>
      <div role="menu" tabindex="-1"><div id="menuItem" role="menuitem" tabindex="-1">Opus</div></div>
      <div role="dialog"><input id="dialogField" /><button id="dialogButton">OK</button></div>
      <button id="picker">Weight</button>
      <input id="find" />
      <div hidden><input id="hiddenField" /></div>
    </div>`;
});

afterAll(() => uninstall());

const apply = (s: State) => {
  useWorkspaceStore.setState({
    dashboardShown: s.screen === "dashboard",
    publishedSite: s.screen === "published" ? ({ id: "s" } as never) : null,
  });
  useInspectorStore.setState({ active: s.tool === "inspect" });
  useCommentStore.setState({ active: s.tool === "comment" });
  if (s.focus === "none") (document.activeElement as HTMLElement | null)?.blur();
  else $(s.focus).focus();
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  if (s.textSelected) {
    const range = document.createRange();
    range.selectNodeContents($("transcript"));
    selection.addRange(range);
  }
};

// A key pressed where the focus is: what handled it (by the log), and whether
// the page was told it was handled.
const press = (k: Key) => {
  const before = getKeyLog().length;
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...k });
  (document.activeElement ?? document.body).dispatchEvent(event);
  const entries = getKeyLog().slice(before);
  const handled = entries.map((e) => e.handledBy).filter(Boolean);
  return { handledBy: handled[0] ?? null, handlers: handled.length, prevented: event.defaultPrevented, entries };
};

const at = (s: State, k: Key) => {
  apply(s);
  return press(k);
};

const bare = (k: Key) => !("metaKey" in k) && !("altKey" in k);

test("a key does what it would in a fresh window, whatever was pressed before (nothing is kept between presses)", () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 12 }), step, (history, last) => {
      install();
      for (const h of history) at(h.state, h.key);
      const after = at(last.state, last.key).handledBy;
      install();
      expect(at(last.state, last.key).handledBy).toBe(after);
    }),
  );
});

test("one thing at most handles a key, the page is told so, and the log says why each before it passed", () => {
  install();
  fc.assert(
    fc.property(step, ({ state: s, key: k }) => {
      const r = at(s, k);
      expect(r.handlers).toBeLessThanOrEqual(1);
      expect(r.prevented).toBe(r.handledBy !== null);
      for (const e of r.entries) {
        const ran = e.tried.filter((t) => !t.skipped);
        expect(ran.map((t) => t.by)).toEqual(e.handledBy ? [e.handledBy] : []);
        if (e.handledBy) expect(e.tried.at(-1)).toEqual({ by: e.handledBy });
      }
    }),
  );
});

test("a text field, a menu or a dialog keeps every key without Cmd, Ctrl or Alt", () => {
  install();
  fc.assert(
    fc.property(
      state.filter((s) => TEXT_FIELDS.includes(s.focus) || OVERLAID.includes(s.focus)),
      key.filter(bare),
      (s, k) => {
        expect(at(s, k).handledBy).toBeNull();
      },
    ),
  );
});

test("Backspace, Enter, Space and the arrows are never the app's, wherever the focus is: no frames deleted by Backspace, a button's click, a list's or a select's moves", () => {
  install();
  const native = fc.constantFrom<KeyboardEventInit>(
    ...["Backspace", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].flatMap((key) => [{ key }, { key, shiftKey: true }]),
  );
  fc.assert(
    fc.property(state, native, (s, k) => {
      apply(s);
      const r = press(k as Key);
      expect({ handledBy: r.handledBy, prevented: r.prevented }).toEqual({ handledBy: null, prevented: false });
    }),
  );
});

test("what a key is pressed in keeps a key it handles: the canvas's keys run after it, and not then", () => {
  install();
  // As the Design panel's select: it handles its keys (preventDefault).
  $("picker").addEventListener("keydown", (e) => {
    if (!e.metaKey && !e.altKey) e.preventDefault();
  });
  fc.assert(
    fc.property(state, key.filter(bare), (s, k) => {
      apply(s);
      $("picker").focus();
      expect(press(k).handledBy).toBeNull();
    }),
  );
});

test("with no workspace on screen, nothing of the workspace's acts: only the dashboard's find, on the dashboard", () => {
  install();
  fc.assert(
    fc.property(state.filter((s) => s.screen !== "workspace"), key, (s, k) => {
      const { handledBy } = at(s, k);
      expect(handledBy === null || (handledBy === "dashboard.find" && s.screen === "dashboard")).toBe(true);
    }),
  );
});

test("the panels' and find's keys work anywhere in the workspace: typing, in a menu, on a control", () => {
  install();
  const anywhere = fc.constantFrom<[Key, CommandId]>(
    [{ key: "b", metaKey: true }, "panels.toggleSide"],
    [{ key: "∫", code: "KeyB", metaKey: true, altKey: true }, "panels.toggleRight"],
    [{ key: "\\", code: "Backslash", metaKey: true }, "panels.toggleAll"],
    [{ key: "f", metaKey: true }, "canvas.find"],
  );
  fc.assert(
    fc.property(state.map((s) => ({ ...s, screen: "workspace" as const })), anywhere, (s, [k, command]) => {
      expect(at(s, k).handledBy).toBe(command);
    }),
  );
});

test("a copy or a cut with text selected is the page's, wherever the focus is", () => {
  install();
  fc.assert(
    fc.property(state.map((s) => ({ ...s, textSelected: true })), fc.constantFrom("copy", "cut"), (s, type) => {
      apply(s);
      const event = new Event(type, { bubbles: true, cancelable: true });
      $("transcript").dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }),
  );
});

test("the newest open layer that takes Escape handles it, and the canvas's Escape only if every layer passes it on", () => {
  fc.assert(
    fc.property(fc.array(fc.boolean(), { maxLength: 5 }), (takes) => {
      install();
      const off = takes.map((take, i) => pushLayer(`l${i}`, { Escape: () => (take ? undefined : false) }));
      const newest = takes.lastIndexOf(true);
      expect(at({ focus: "none", tool: "pointer", screen: "workspace", textSelected: false }, { key: "Escape" }).handledBy).toBe(
        newest >= 0 ? `layer:l${newest}` : "canvas.deselect",
      );
      off.forEach((f) => f());
    }),
  );
});
