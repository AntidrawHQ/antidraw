import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { FeedbackButtonHeadline } from "@/renderer/components/FeedbackButtonHeadline";
import { McpSetup } from "@/renderer/components/McpSetup";
import { PanelLayoutButtons } from "@/renderer/components/PanelLayoutButtons";
import { PublishButton } from "@/renderer/components/PublishButton";
import { ThemeMenu } from "@/renderer/components/ThemeMenu";
import { UpdateReminder } from "@/renderer/components/UpdateReminder";
import { AvatarIcon } from "@/renderer/components/AvatarIcon";
import { Svg, ic } from "@/renderer/dashboard/kit";
import { useUpdatePrompt } from "@/renderer/hooks/use-update-prompt";
import { useUpdateStore } from "@/renderer/store/update";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { closePublished, showDashboard, useCloseWorkspace, useWorkspaces } from "@/renderer/lib/workspace-ops";
import { cn } from "@/renderer/lib/utils";
import { setTitlebarSlot } from "@/renderer/published/titlebar-slot";

// main.ts centres the traffic lights in it (trafficLightPosition).
export const TITLEBAR_HEIGHT = 46;

const NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;

// To PostHog, through main. Rejects when it didn't send, which the panel shows.
const sendFeedback = (message: string, email?: string) => window.electronAPI.sendFeedback(message, email);

// One of the window's tabs. Not a <button>: the workspace's holds its close
// button. Its label is medium, as the rest of the bar's text is (the MCP
// chip, Publish), and in both states: a tab keeps its width when it's picked.
const Tab = ({
  on,
  onSelect,
  className,
  children,
}: {
  on: boolean;
  onSelect: () => void;
  className?: string;
  children: ReactNode;
}) => (
  <div
    role="tab"
    aria-selected={on}
    tabIndex={0}
    onClick={onSelect}
    onKeyDown={(e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) onSelect();
    }}
    style={NO_DRAG}
    className={cn(
      "group flex h-[30px] cursor-default items-center gap-2 rounded-[8px] pr-2 pl-2.5 text-[13px] font-medium outline-none focus-visible:bg-(--ad-tab-hover) light:focus-visible:ring-1 light:focus-visible:ring-inset light:focus-visible:ring-(--ad-focus)",
      // In light --ad-tab-on looks the same as the hover fill on the white bar.
      on ? "bg-(--ad-tab-on) light:bg-[#EBEBEB] text-(--ad-tab-text-on)" : "text-(--ad-tab-text) hover:bg-(--ad-tab-hover)",
      className,
    )}
  >
    {children}
  </div>
);

// A tab's close button: always there on the tab showing, on hover otherwise.
const CloseTab = ({ shown, onClose }: { shown: boolean; onClose: () => void }) => (
  <button
    onClick={(e) => {
      e.stopPropagation();
      onClose();
    }}
    aria-label="Close tab"
    className={cn(
      "grid size-4 shrink-0 place-items-center rounded text-(--ad-tab-text) hover:text-(--ad-text-hover) focus-visible:opacity-100",
      shown ? "" : "opacity-0 group-hover:opacity-100",
    )}
  >
    <Svg size={11} sw={2}>
      {ic.close}
    </Svg>
  </button>
);

const leaveTabs = () => {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.closest("[role=tablist]")) focused.blur();
};

// The main window's titlebar: its two tabs, the Dashboard and the one
// workspace, or published site, that's open, then what's for a workspace
// (the MCP setup, Publish) or for a site (View only, Copy link, Fork: drawn
// by the viewer, in the place this holds for them).
export const Titlebar = ({ tabs = true }: { tabs?: boolean }) => {
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const dashboardShown = useWorkspaceStore((s) => s.dashboardShown);
  const publishedSite = useWorkspaceStore((s) => s.publishedSite);
  const setDashboardShown = useWorkspaceStore((s) => s.setDashboardShown);
  const { data: workspaces } = useWorkspaces();
  const activeWorkspace = workspaces?.find((ws) => ws.id === activeWorkspaceId);
  // The last workspace in the tab, kept after it's closed: a publish of it
  // under way keeps its button, and shows its result.
  const [lastWorkspace, setLastWorkspace] = useState(activeWorkspace);
  if (activeWorkspace && activeWorkspace !== lastWorkspace) setLastWorkspace(activeWorkspace);
  const closeWorkspace = useCloseWorkspace();
  // Back on the canvas, its keys are back too: they're the canvas's only
  // while nothing else has focus (renderer/inspector, renderer/comments), and
  // a click or Enter leaves it on a tab. Whatever brought the canvas back:
  // the workspace's tab, or an agent's open_workspace or focus_component, or
  // a frame window's Show, from under the Dashboard tab.
  useEffect(() => {
    if (!dashboardShown) leaveTabs();
  }, [dashboardShown]);
  const showWorkspace = () => {
    leaveTabs();
    setDashboardShown(false);
  };
  const { pendingVersion, showReminder } = useUpdatePrompt();
  const clearDismissal = useUpdateStore((state) => state.clearDismissal);

  return (
    <div
      // pl-[76px] keeps the tabs clear of the traffic lights. The rule is under
      // either tab: the dashboard is the bar's colour, as the workspace view is.
      className="relative flex h-[46px] w-full shrink-0 items-center gap-1.5 border-b border-(--ad-divider) bg-(--ad-chrome) pr-2 pl-[76px] font-sans antialiased drag-region"
    >
      {tabs && (
        // Clipped across, in a window too narrow for them: drawn under the
        // right-hand controls, the close button would take their clicks.
        <div role="tablist" className="flex min-w-0 items-center gap-1.5 overflow-x-clip">
          <Tab on={dashboardShown} onSelect={showDashboard} className="shrink-0">
            {/* sw 2: at 14px the default 1.6 draws under a pixel, fainter
                than the label beside it. */}
            <Svg size={14} sw={2}>
              {ic.grid}
            </Svg>
            <span>Dashboard</span>
          </Tab>
          {activeWorkspace && (
            <Tab on={!dashboardShown} onSelect={showWorkspace} className="min-w-0">
              {/* Its icon, as the switcher had it; gone in a narrow window,
                  for the close button's room. */}
              <span className="max-[640px]:hidden">
                <AvatarIcon name={activeWorkspace.name} size={16} />
              </span>
              <span className="max-w-[180px] truncate">{activeWorkspace.name}</span>
              <CloseTab shown={!dashboardShown} onClose={() => void closeWorkspace()} />
            </Tab>
          )}
          {/* In the workspace's place, never beside it. */}
          {publishedSite && !activeWorkspace && (
            <Tab on={!dashboardShown} onSelect={showWorkspace} className="min-w-0">
              <Svg size={14} sw={2} className="shrink-0 max-[640px]:hidden">
                {ic.eye}
              </Svg>
              <span className="max-w-[180px] truncate">{publishedSite.title}</span>
              <CloseTab shown={!dashboardShown} onClose={closePublished} />
            </Tab>
          )}
        </div>
      )}
      <div className="relative ml-auto flex min-w-0 shrink-0 items-center gap-2">
        {/* Shown once the update toast is dismissed; clicking brings it back. */}
        {showReminder && pendingVersion && (
          <UpdateReminder version={pendingVersion} onClick={clearDismissal} />
        )}
        {/* For the open workspace's canvas, so only while it's the tab
            showing. Hidden rather than unmounted, also once its tab is
            closed: a publish under way keeps its place. */}
        {lastWorkspace && (
          <div className={cn("flex items-center gap-2", (dashboardShown || !activeWorkspace) && "hidden")}>
            <PanelLayoutButtons />
            <FeedbackButtonHeadline onSend={sendFeedback} />
            <McpSetup />
            <PublishButton
              workspaceId={lastWorkspace.id}
              workspaceName={lastWorkspace.name}
              siteUrl={lastWorkspace.siteUrl}
              publishedAt={lastWorkspace.publishedAt}
              hidden={dashboardShown || !activeWorkspace}
            />
          </div>
        )}
        {/* The theme, on the Dashboard tab: the canvas's bar is full. */}
        {tabs && dashboardShown && <ThemeMenu />}
        {/* A published site's controls (published/PublishedViewer.tsx). */}
        <div ref={setTitlebarSlot} className="contents" />
      </div>
    </div>
  );
};
