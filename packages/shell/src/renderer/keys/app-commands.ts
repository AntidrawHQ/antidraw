import { useWorkspaceStore } from "@/renderer/store/workspace";
import { track } from "@/renderer/lib/analytics";
import { registerCommand } from "./dispatcher";
import { workspaceMounted } from "./context";

// The commands that need no component: they only change the app's stores.
// Registered once, at startup, with installKeys. A command that needs a
// component's state, or only makes sense while it's up (the right panel's
// toggle, the canvas's edits), is that component's: useCommand.
//
// The panels are the workspace's: with none in the window (the login and
// onboarding pages, a frame's own window), their keys pass on.

export const registerAppCommands = () => {
  const off = [
    registerCommand("panels.toggleSide", () => {
      if (!workspaceMounted()) return false;
      const s = useWorkspaceStore.getState();
      // With the UI hidden (Mod+\), it comes back with the side panel open.
      track("panel_toggled", { panel: "side", open: s.uiHidden || !s.sidePanelOpen, via: "shortcut" });
      s.toggleSidePanel();
    }),
    // All the UI around the canvas, as Figma's Show/Hide UI. Held down, it
    // toggles once, not again on each repeat (the repeats are still taken).
    registerCommand("panels.toggleAll", (e) => {
      if (!workspaceMounted()) return false;
      if (e.repeat) return;
      const s = useWorkspaceStore.getState();
      track("panel_toggled", { panel: "all", open: s.uiHidden, via: "shortcut" });
      s.setUiHidden(!s.uiHidden);
    }),
  ];
  return () => off.forEach((f) => f());
};
