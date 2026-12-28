import { Files, MessageSquare } from "lucide-react";
import { cn } from "@/renderer/lib/utils";
import { keyLabel } from "@/renderer/keys/react";
import { useWorkspaceStore, type SidePanel } from "./store/workspace";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./components/ui/tooltip";
import { track } from "@/renderer/lib/analytics";

const tabs = [
  { id: "chat", icon: MessageSquare, label: "Chat", command: "panels.toggleChat" },
  { id: "pages", icon: Files, label: "Pages", command: "panels.togglePages" },
] as const satisfies { id: SidePanel; [more: string]: unknown }[];

// The side panels' buttons, each of which opens and closes its own.
export const IconStrip = () => {
  const sidePanels = useWorkspaceStore((s) => s.sidePanels);
  const toggleSidePanel = useWorkspaceStore((s) => s.toggleSidePanel);
  const uiHidden = useWorkspaceStore((s) => s.uiHidden);

  return (
    <div className={cn("w-12 shrink-0 bg-(--ad-chrome) flex flex-col items-stretch border-r border-(--ad-divider)", uiHidden && "hidden")}>
      {tabs.map((tab) => {
        const open = sidePanels[tab.id];
        return (
          <Tooltip key={tab.id}>
            <TooltipTrigger asChild>
              <button
                aria-label={tab.label}
                aria-pressed={open}
                onClick={() => {
                  track("side_panel_tab_selected", { tab: tab.id, open: !open });
                  toggleSidePanel(tab.id);
                }}
                className={cn(
                  "h-12 flex items-center justify-center border-none cursor-pointer transition-colors",
                  open
                    ? "bg-(--ad-w-10) text-(--ad-text-1)"
                    : "bg-transparent text-(--ad-text-4) hover:text-(--ad-text-0) hover:bg-(--ad-w-06)"
                )}
              >
                <tab.icon className="w-[18px] h-[18px]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={4}>
              {tab.label} <span className="ml-1 opacity-60">{keyLabel(tab.command)}</span>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
};
