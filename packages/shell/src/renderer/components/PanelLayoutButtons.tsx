import type { CSSProperties } from "react";
import { Columns2, Columns3, type LucideIcon } from "lucide-react";
import { cn } from "@/renderer/lib/utils";
import { useWorkspaceStore, type PanelLayout } from "@/renderer/store/workspace";

const NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;

const LAYOUTS: { id: PanelLayout; Icon: LucideIcon; label: string }[] = [
  { id: "both", Icon: Columns3, label: "Chat and pages side by side" },
  { id: "one", Icon: Columns2, label: "One panel at a time" },
];

// The titlebar's: whether the chat and the pages can both be open, or one
// takes the other's place.
export const PanelLayoutButtons = () => {
  const layout = useWorkspaceStore((s) => s.panelLayout);
  const setPanelLayout = useWorkspaceStore((s) => s.setPanelLayout);
  return (
    // Gone in a narrow window, which hasn't the room (nor for two panels).
    <div style={NO_DRAG} className="flex items-center gap-0.5 max-[640px]:hidden">
      {LAYOUTS.map(({ id, Icon, label }) => (
        <button
          key={id}
          onClick={() => setPanelLayout(id)}
          aria-pressed={layout === id}
          aria-label={label}
          title={label}
          className={cn(
            "grid size-[26px] place-items-center rounded-[8px] outline-none focus-visible:ring-1 focus-visible:ring-(--ad-focus)",
            layout === id
              ? "bg-(--ad-tab-on) text-(--ad-tab-text-on) light:bg-[#EBEBEB]"
              : "text-(--ad-tab-text) hover:bg-(--ad-tab-hover)",
          )}
        >
          <Icon size={15} strokeWidth={1.8} />
        </button>
      ))}
    </div>
  );
};
