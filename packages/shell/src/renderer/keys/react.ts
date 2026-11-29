import { useEffect, useRef } from "react";
import { formatForDisplay } from "@tanstack/react-hotkeys";
import { keyPlatform, pushLayer, registerCommand, type LayerKeys, type LayerOptions, type Run } from "./dispatcher";
import { KEYMAP, type CommandId } from "./keymap";
import { focusScrollerOnPress, type Region } from "./context";

// A command this component handles while it's mounted. The handler can change
// every render: the latest one runs.
export const useCommand = <E extends Event = KeyboardEvent>(id: CommandId, run: Run<E>) => {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => registerCommand<E>(id, (e) => latest.current(e)), [id]);
};

// Takes these keys, ahead of every binding, while `open`: a popover, a
// message that Esc dismisses, a frame's interactive mode.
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

// A part of the workspace the keys tell apart (keys/context). A press anywhere
// in it puts the focus in it: on what it pressed, the scroller under it, or the
// part itself (its plain text).
export const keyRegion = (part: Region) => ({
  "data-key-region": part,
  tabIndex: -1,
  onMouseDown: (e: React.MouseEvent<HTMLElement>) => focusScrollerOnPress(e.nativeEvent, e.currentTarget),
});
