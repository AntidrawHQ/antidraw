import { useEffect, useRef } from "react";
import { formatForDisplay } from "@tanstack/react-hotkeys";
import { keyPlatform, pushLayer, registerCommand, type LayerKeys, type LayerOptions, type Run } from "./dispatcher";
import { KEYMAP, type CommandId } from "./keymap";
import { letGoOfFocusOutside } from "./context";

// A command this component handles while it's mounted. The handler can change
// every render: the latest one runs.
export const useCommand = <E extends Event = KeyboardEvent>(id: CommandId, run: Run<E>) => {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => registerCommand<E>(id, (e) => latest.current(e)), [id]);
};

// Takes these keys while `open`, ahead of every binding and of the page's own
// handlers: a popover, a message that Esc dismisses.
export const useKeyLayer = (name: string, open: boolean, keys: LayerKeys, options?: LayerOptions) => {
  const latest = useRef(keys);
  latest.current = keys;
  // Only the keys it has a handler for: one left undefined isn't the layer's.
  const hotkeys = Object.keys(keys)
    .filter((k) => keys[k])
    .join(" ");
  const whileTyping = !!options?.whileTyping;
  useEffect(() => {
    if (!open || !hotkeys) return;
    const proxies = Object.fromEntries(
      hotkeys.split(" ").map((hotkey) => [hotkey, (e: KeyboardEvent) => latest.current[hotkey]?.(e)]),
    );
    return pushLayer(name, proxies, { whileTyping });
  }, [name, open, hotkeys, whileTyping]);
};

// The key a command is bound to, for a menu or a tooltip: "⌘D", "Ctrl+D".
export const keyLabel = (id: CommandId): string | undefined => {
  const platform = keyPlatform();
  const b = KEYMAP.find((b) => b.command === id && (!("platforms" in b) || !b.platforms || b.platforms.includes(platform)));
  if (!b) return undefined;
  return formatForDisplay("key" in b ? b.key : b.shows, { platform }).replace(/ /g, "");
};

// The canvas's root: a press on its frames takes the focus from outside
// them, the chat's draft or a Design field (letGoOfFocusOutside), as a plain
// click on a frame does. On pointerdown: React Flow cancels a Shift+click's,
// and Chromium then sends no mousedown and moves no focus. Not a press on the
// right panel: Chromium leaves the focus be for a press on its scrollbar, as
// the chat's draft should be.
export const pressTakesFocus = {
  onPointerDownCapture: (e: React.PointerEvent<HTMLElement>) => {
    const frames = e.target instanceof Element && e.target.closest(".react-flow");
    if (frames) letGoOfFocusOutside(frames, e.target);
  },
};
