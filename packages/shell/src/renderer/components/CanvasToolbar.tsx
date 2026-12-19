import { Panel } from "@xyflow/react";
import { MessageCircle, MousePointer2, SquareDashedMousePointer } from "lucide-react";
import { cn } from "@/renderer/lib/utils";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/renderer/components/ui/tooltip";
import { pickCanvasTool, useCanvasTool, type CanvasTool } from "@/renderer/store/canvas-tool";
import { letGoOfFocus } from "@/renderer/keys/context";

// The canvas's tool rail, floating at its top left. The active tool stays
// neutral in dark: a soft white fill and a brighter icon, no mode colours. In
// light it's the one blue, as Figma's (theme.css's --ad-tool-on-*).
//   Pointer   select and move frames
//   Inspect   hover and click elements inside a frame, tag them for Claude
//   Comment   click a frame to pin a comment for Claude (comments/CommentFlow)

type Mode = CanvasTool;

export const TOOLS: { id: Mode; label: string; Icon: typeof MousePointer2 }[] = [
  { id: "pointer", label: "Pointer", Icon: MousePointer2 },
  { id: "inspect", label: "Inspect", Icon: SquareDashedMousePointer },
  { id: "comment", label: "Comment", Icon: MessageCircle },
];

const railShadow = "var(--ad-float-shadow)";
const idle = "text-(--ad-ink-50) hover:bg-(--ad-w-05) hover:text-(--ad-ink-85)";
const on = "text-(--ad-tool-on-fg)";

// One tool: also the preview window's titlebar's (PreviewWindow).
export const ToolButton = ({
  label,
  Icon,
  active,
  onClick,
  size,
  tooltipSide,
}: {
  label: string;
  Icon: typeof MousePointer2;
  active: boolean;
  onClick: () => void;
  size: number;
  tooltipSide: "right" | "bottom";
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        // A click picks the tool without taking focus, which would ring it
        // once a key is pressed: Tab still focuses (and rings) it. What had the
        // focus (the chat) lets go of it, so the tools' keys are the canvas's.
        onMouseDown={(e) => {
          e.preventDefault();
          letGoOfFocus();
        }}
        onClick={onClick}
        aria-pressed={active}
        aria-label={label}
        className={cn("relative grid place-items-center rounded-[8px]", active ? on : idle)}
        style={{ width: size, height: size }}
      >
        {active && (
          <span className="absolute inset-0 rounded-[8px] bg-(--ad-tool-on-bg) ring-1 ring-(--ad-tool-on-ring)" />
        )}
        <Icon size={16} strokeWidth={1.75} className="relative" />
      </button>
    </TooltipTrigger>
    {/* No animation, so moving between tools never lags. */}
    <TooltipContent side={tooltipSide} sideOffset={4} style={{ animation: "none" }}>
      {label}
    </TooltipContent>
  </Tooltip>
);

export const CanvasToolbar = () => {
  const mode = useCanvasTool();
  // Hidden with the rest of the chrome (Mod+\); its keys still pick tools.
  const uiHidden = useWorkspaceStore((s) => s.uiHidden);

  // Picking a tool selects it; picking the active one again leaves it on.
  const select = (id: Mode) => pickCanvasTool(id, "click");

  if (uiHidden) return null;
  return (
    <Panel position="top-left">
      <div
        className="flex flex-col gap-0.5 rounded-[12px] bg-(--ad-float) p-1"
        style={{ boxShadow: railShadow }}
      >
        {TOOLS.map((t) => (
          <ToolButton
            key={t.id}
            label={t.label}
            Icon={t.Icon}
            active={mode === t.id}
            onClick={() => select(t.id)}
            size={32}
            tooltipSide="right"
          />
        ))}
      </div>
    </Panel>
  );
};
