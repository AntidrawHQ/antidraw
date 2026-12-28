import { isPanelShown, useWorkspaceStore, type SidePanel } from "@/renderer/store/workspace";
import { track } from "@/renderer/lib/analytics";
import { useCommand } from "./react";

// The workspace view's own keys: the panels around the canvas. Registered while
// the view is mounted (App), so they're nowhere else: not on the login or
// onboarding pages, a published site, or a frame's own window.

// Mod+B: the chat. Mod+Shift+B: the pages. With the UI hidden (Mod+\), it
// comes back with that panel open.
export const togglePanel = (panel: SidePanel) => () => {
  const s = useWorkspaceStore.getState();
  track("panel_toggled", { panel, open: !isPanelShown(s, panel), via: "shortcut" });
  s.toggleSidePanel(panel);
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
  useCommand("panels.toggleChat", togglePanel("chat"));
  useCommand("panels.togglePages", togglePanel("pages"));
  useCommand("panels.toggleAll", toggleAll);
  return null;
};
