import { create } from "zustand";
import { track } from "@/renderer/lib/analytics";

// The canvas's tool, one at a time: the Pointer moves and selects frames,
// Inspect picks elements in them, Comment pins notes on them. One field, so
// two tools can't be on at once.
//
// Each tool's own state (the inspector's pick, the open comment) is in its
// store. Leaving a tool clears what only makes sense while it's on
// (comments/store), and picking one opens its section of the right panel
// (design/store): both subscribe here.

export type CanvasTool = "pointer" | "inspect" | "comment";

export const useCanvasToolStore = create<{ tool: CanvasTool }>(() => ({ tool: "pointer" }));

export const useCanvasTool = (): CanvasTool => useCanvasToolStore((s) => s.tool);
export const getCanvasTool = (): CanvasTool => useCanvasToolStore.getState().tool;

// A tool the app switches to (opening a comment's pin, say).
export const setCanvasTool = (tool: CanvasTool) => useCanvasToolStore.setState({ tool });

// A tool the user picked, on a toolbar or by its key: counted when it changes the tool.
export const pickCanvasTool = (tool: CanvasTool, via: "click" | "shortcut") => {
  if (getCanvasTool() !== tool) track("canvas_tool_selected", { tool, via });
  setCanvasTool(tool);
};

// A tool's controls going (the canvas leaving): back to the pointer, if it
// was that tool's turn.
export const leaveCanvasTool = (tool: CanvasTool) => {
  if (getCanvasTool() === tool) setCanvasTool("pointer");
};
