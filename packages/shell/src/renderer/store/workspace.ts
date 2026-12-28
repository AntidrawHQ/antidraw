import { create } from "zustand";
import type { PublishedSite } from "@/main/api";

// The panels beside the canvas, in the order they're in.
export type SidePanel = "chat" | "pages";
// Both can be open, or one takes the other's place.
export type PanelLayout = "both" | "one";

type WorkspaceStore = {
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string | null) => void;
  // What the window's other tab holds when it isn't a workspace: a published
  // site, view-only (renderer/published). Never both: opening one closes the
  // other (lib/workspace-ops.ts).
  publishedSite: PublishedSite | null;
  setPublishedSite: (site: PublishedSite | null) => void;
  // The Dashboard tab is the one showing: the workspaces list, over what the
  // other tab holds, which keeps running under it.
  dashboardShown: boolean;
  setDashboardShown: (shown: boolean) => void;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  // Shows a conversation in the chat panel from outside it (a comment set's
  // Open), even over the panel's chat list. `conversationShown` counts the
  // requests: the panel closes its list on each.
  showConversation: (id: string) => void;
  conversationShown: number;
  // Which are open. In the "one" layout, never both.
  sidePanels: Record<SidePanel, boolean>;
  panelLayout: PanelLayout;
  setPanelLayout: (layout: PanelLayout) => void;
  showSidePanel: (panel: SidePanel) => void;
  toggleSidePanel: (panel: SidePanel) => void;
  // Mod+\ hides the chrome around the canvas, as Figma's Show/Hide UI: the
  // icon strip, the side panels, the right panel and the tool rail. Each keeps
  // its own open or folded state under it, and is as it was when shown again.
  uiHidden: boolean;
  setUiHidden: (hidden: boolean) => void;
  focusComponentName: string | null;
  // Whether the canvas goes to it at once (jump) rather than gliding there.
  focusJump: boolean;
  setFocusComponentName: (name: string | null, jump?: boolean) => void;
  codePanelComponentName: string | null;
  setCodePanelComponentName: (name: string | null) => void;
};

type Panels = Pick<WorkspaceStore, "sidePanels" | "panelLayout" | "uiHidden">;

// Hidden with the rest of the chrome, a panel isn't open to whoever looks.
export const isPanelShown = (s: Panels, panel: SidePanel) => s.sidePanels[panel] && !s.uiHidden;

const withPanel = (s: Panels, panel: SidePanel) => ({
  sidePanels: { ...(s.panelLayout === "one" ? { chat: false, pages: false } : s.sidePanels), [panel]: true },
  uiHidden: false,
});

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  activeWorkspaceId: null,
  setActiveWorkspaceId: (id) => set({ activeWorkspaceId: id }),
  publishedSite: null,
  setPublishedSite: (site) => set({ publishedSite: site }),
  dashboardShown: false,
  setDashboardShown: (shown) => set({ dashboardShown: shown }),
  activeConversationId: null,
  setActiveConversationId: (id) => set({ activeConversationId: id }),
  showConversation: (id) =>
    set((s) => ({
      ...withPanel(s, "chat"),
      activeConversationId: id,
      conversationShown: s.conversationShown + 1,
    })),
  conversationShown: 0,
  sidePanels: { chat: true, pages: true },
  panelLayout: "both",
  // To one: the chat stays if it's open, or else the pages. To both: both open.
  setPanelLayout: (layout) =>
    set((s) => {
      if (layout === s.panelLayout) return s;
      const { chat, pages } = s.sidePanels;
      return {
        panelLayout: layout,
        sidePanels: layout === "both" ? { chat: true, pages: true } : { chat, pages: pages && !chat },
        uiHidden: false,
      };
    }),
  showSidePanel: (panel) => set((s) => withPanel(s, panel)),
  // With the chrome hidden, it comes back with the panel open.
  toggleSidePanel: (panel) =>
    set((s) => (isPanelShown(s, panel) ? { sidePanels: { ...s.sidePanels, [panel]: false } } : withPanel(s, panel))),
  uiHidden: false,
  setUiHidden: (hidden) => set({ uiHidden: hidden }),
  focusComponentName: null,
  focusJump: false,
  setFocusComponentName: (name, jump = false) => set({ focusComponentName: name, focusJump: jump }),
  codePanelComponentName: null,
  setCodePanelComponentName: (name) => set({ codePanelComponentName: name }),
}));
