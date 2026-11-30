import { useEffect } from "react";
import type { WalkDirection } from "@/agent/protocol";
import { useCommand } from "@/renderer/keys/react";
import { clearSelection, tagSelection, walk } from "./bridge";
import { useInspectorStore } from "./store";
import { pickCanvasTool } from "../comments/store";

// The inspector's commands, mounted inside the canvas. Its switch is the
// canvas toolbar's Inspect tool. The keys, and when they apply (a workspace
// up; Enter and the arrows while inspecting), are the keymap's (keys/keymap):
//   I            start inspecting (it stays on: Esc or V stops it)
//   V            back to the pointer: stop inspecting, as Figma's Move tool
//   Esc          clear the selection, then stop inspecting
//   Enter        tag the selection for the next chat message
//   ↑ ↓ ← →      parent, first child, previous and next sibling

const inspecting = () => useInspectorStore.getState();

// With nothing picked, the key is the page's.
const onPick = (act: () => void) => () => {
  if (!inspecting().selection) return false;
  act();
};

const useWalk = (id: "inspect.parent" | "inspect.child" | "inspect.previous" | "inspect.next", direction: WalkDirection) =>
  useCommand(id, onPick(() => void walk(direction)));

export const InspectorControls = () => {
  useCommand("tool.inspect", () => pickCanvasTool("inspect", "shortcut"));
  useCommand("tool.pointer", () => pickCanvasTool("pointer", "shortcut"));
  useCommand("inspect.tag", onPick(() => void tagSelection()));
  useWalk("inspect.parent", "parent");
  useWalk("inspect.child", "child");
  useWalk("inspect.previous", "prev");
  useWalk("inspect.next", "next");
  useCommand("inspect.escape", () => {
    const s = inspecting();
    if (s.selection) clearSelection();
    else s.setActive(false);
  });

  // Leaving the canvas ends inspecting, and the frame's selection.
  useEffect(
    () => () => {
      useInspectorStore.getState().setActive(false);
      clearSelection();
    },
    [],
  );

  return null;
};
