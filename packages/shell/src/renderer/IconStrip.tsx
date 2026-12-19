import { MessageSquare, Blocks } from "lucide-react";
import { cn } from "@/renderer/lib/utils";
import { useWorkspaceStore } from "./store/workspace";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./components/ui/tooltip";
import { track } from "@/renderer/lib/analytics";

const tabs = [
  { id: "chat" as const, icon: MessageSquare, label: "Chat" },
  { id: "components" as const, icon: Blocks, label: "Components" },
];

export const IconStrip = () => {
  const activeSidePanel = useWorkspaceStore((s) => s.activeSidePanel);
  const setActiveSidePanel = useWorkspaceStore((s) => s.setActiveSidePanel);
  const open = useWorkspaceStore((s) => s.sidePanelOpen);
  const uiHidden = useWorkspaceStore((s) => s.uiHidden);


  return (
    <div className={cn("w-12 shrink-0 bg-(--ad-chrome) flex flex-col items-stretch border-r border-(--ad-divider)", uiHidden && "hidden")}>
      {tabs.map((tab) => {
        const isActive = open && activeSidePanel === tab.id;
        return (
          <Tooltip key={tab.id}>
            <TooltipTrigger asChild>
              <button
                onClick={() => {
                  track("side_panel_tab_selected", { tab: tab.id });
                  setActiveSidePanel(tab.id);
                }}
                className={cn(
                  "h-12 flex items-center justify-center border-none cursor-pointer transition-colors",
                  isActive
                    ? "bg-(--ad-w-10) text-(--ad-text-1)"
                    : "bg-transparent text-(--ad-text-4) hover:text-(--ad-text-0) hover:bg-(--ad-w-06)"
                )}
              >
                <tab.icon className="w-[18px] h-[18px]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={4}>
              {tab.label}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
};
