import { useEffect } from "react";
import { useCommand } from "@/renderer/keys/react";
import { clearSelection } from "./bridge";
import { useInspectorStore } from "./store";
import { leaveCanvasTool, pickCanvasTool, setCanvasTool } from "../store/canvas-tool";

// The inspector's commands, mounted inside the canvas. Its switch is the
// canvas toolbar's Inspect tool. The keys, and when they apply (a workspace
// up; Esc while inspecting), are the keymap's (keys/keymap):
//   I            start inspecting (it stays on: Esc or V stops it)
//   V            back to the pointer: stop inspecting, as Figma's Move tool
//   Esc          clear the selection, then stop inspecting

const inspecting = () => useInspectorStore.getState();

export const InspectorControls = () => {
  useCommand("tool.inspect", () => pickCanvasTool("inspect", "shortcut"));
  useCommand("tool.pointer", () => pickCanvasTool("pointer", "shortcut"));
  useCommand("inspect.escape", () => {
    const s = inspecting();
    if (s.selection) clearSelection();
    else setCanvasTool("pointer");
  });

  // Leaving the canvas ends inspecting, and the frame's selection.
  useEffect(
    () => () => {
      leaveCanvasTool("inspect");
      clearSelection();
    },
    [],
  );

  return null;
};
