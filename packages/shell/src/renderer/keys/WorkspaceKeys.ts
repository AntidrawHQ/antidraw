import { useWorkspaceStore } from "@/renderer/store/workspace";
import { track } from "@/renderer/lib/analytics";
import { useCommand } from "./react";

// The workspace view's own keys: the panels around the canvas. Registered while
// the view is mounted (App), so they're nowhere else: not on the login or
// onboarding pages, a published site, or a frame's own window.

// Mod+B: the side panel. With the UI hidden (Mod+\), it comes back with the side panel open.
export const toggleSide = () => {
  const s = useWorkspaceStore.getState();
  track("panel_toggled", { panel: "side", open: s.uiHidden || !s.sidePanelOpen, via: "shortcut" });
  s.toggleSidePanel();
};

// Mod+\: all the UI around the canvas, as Figma's Show/Hide UI. Held down, it
// toggles once, not again on each repeat (the repeats are still taken).
export const toggleAll = (e: KeyboardEvent) => {
  if (e.repeat) return;
  const s = useWorkspaceStore.getState();
  track("panel_toggled", { panel: "all", open: s.uiHidden, via: "shortcut" });
  s.setUiHidden(!s.uiHidden);
};

export const WorkspaceKeys = () => {
  useCommand("panels.toggleSide", toggleSide);
  useCommand("panels.toggleAll", toggleAll);
  return null;
};
