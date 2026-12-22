import { motion, LayoutGroup } from "motion/react";
import { Code, RefreshCw, Maximize2 } from "lucide-react";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { cn } from "@/renderer/lib/utils";
import { useTheme } from "@/renderer/lib/theme";
import { SizeMenu } from "./SizeMenu";
import type { FrameSize } from "./frame-size";
import type { ComponentType } from "react";

const spring = { type: "spring" as const, stiffness: 800, damping: 40, mass: 0.4 };
const springGentle = { type: "spring" as const, stiffness: 700, damping: 35, mass: 0.35 };
// Back to a name at once, on a deselect: its frame's width (Canvas) takes it
// in the same frame, with nothing still on its way out to squeeze into it.
const instant = { type: false as const };
// The pill's fill and its name's colour, animated, so literals: theme.css's
// --ad-float, --ad-ink-70 and --ad-ink-55 in each theme. Its fill fades in
// from its own colour, clear, so light's doesn't pass through grey.
const PILL = {
  dark: { bg: "#262626", bgIdle: "rgba(0,0,0,0)", name: "rgba(255,255,255,0.7)", nameIdle: "rgba(255,255,255,0.55)" },
  light: { bg: "#ffffff", bgIdle: "rgba(255,255,255,0)", name: "rgba(0,0,0,0.72)", nameIdle: "rgba(0,0,0,0.58)" },
};

// A button in the toolbar's (@ui-sdk) Toolbar, which arrow keys move between.
const IconBtn = ({
  icon,
  label,
  ariaLabel,
  danger,
  accent,
  onClick,
  size = 28,
}: {
  icon: React.ReactNode;
  label?: string;
  // For a button without a label.
  ariaLabel?: string;
  danger?: boolean;
  accent?: boolean;
  onClick?: () => void;
  size?: number;
}) => (
  <ToolbarButton
    onClick={onClick}
    aria-label={ariaLabel}
    className={cn(
      "flex items-center justify-center gap-[5px] border-none bg-transparent cursor-pointer rounded-md text-xs font-medium font-[inherit] transition-all duration-150 ease-[cubic-bezier(0.25,0.1,0.25,1)] active:scale-[0.92] outline-none focus-visible:text-(--ad-ink-80) focus-visible:ring-1 focus-visible:ring-(--ad-focus)",
      label && "w-auto px-2",
      danger && "text-(--ad-ink-50) hover:text-red-500 hover:bg-red-500/[0.12]",
      accent && "text-(--ad-ink-50) hover:text-indigo-500 hover:bg-indigo-500/15",
      !danger && !accent && "text-(--ad-ink-50) hover:text-(--ad-ink-70) hover:bg-(--ad-w-06)",
    )}
    style={{ width: label ? undefined : size, height: size }}
  >
    {icon}
    {label && <span>{label}</span>}
  </ToolbarButton>
);

const Divider = ({ className }: { className?: string }) => (
  <ToolbarSeparator className={cn("w-px h-4 bg-(--ad-hair-06) shrink-0", className)} />
);

type PillToggleToolbarProps = {
  componentName: string;
  nodeId: string;
  selected?: boolean;
  onRefresh?: () => void;
  onFullscreen?: () => void;
  // Without it, the Code button is left out.
  onSeeCode?: () => void;
  // The frame's size, for its size menu (SizeMenu). Without it, the menu is
  // left out.
  size?: {
    value: FrameSize;
    onChange: (update: (size: FrameSize) => FrameSize) => void;
    huggedHeight: () => number;
    // Rendered in the menu while it's open (Canvas's sizeMenu).
    Covers?: ComponentType;
  };
};

export const PillToggleToolbar = ({ componentName, nodeId, selected, onRefresh, onFullscreen, onSeeCode, size }: PillToggleToolbarProps) => {
  const theme = useTheme();
  return (
    <LayoutGroup id={nodeId}>
      <div>
        <div className="relative h-9 z-[1]">
          <div className="canvas-frame-pill absolute top-0 left-0">
            <motion.div
              transition={selected ? spring : instant}
              className="flex items-center cursor-pointer overflow-visible origin-left h-9 relative"
              initial={false}
              animate={{
                paddingTop: 5,
                paddingBottom: 5,
                paddingLeft: selected ? 12 : 0,
                // None by a name not selected: it takes its frame's width, all of it.
                paddingRight: selected ? 12 : 0,
                background: selected ? PILL[theme].bg : PILL[theme].bgIdle,
                borderRadius: selected ? 20 : 9,
              }}
            >
              <motion.div
                className="absolute inset-0 rounded-[inherit] shadow-(--ad-float-shadow) pointer-events-none"
                animate={{ opacity: selected ? 1 : 0 }}
                transition={selected ? { duration: 0.15, ease: "easeOut" } : instant}
              />
              <motion.span
                className="min-w-0 truncate text-xs font-medium font-[inherit]"
                title={componentName}
                animate={{ color: selected ? PILL[theme].name : PILL[theme].nameIdle }}
                transition={selected ? springGentle : instant}
              >
                {componentName}
              </motion.span>

              {selected && (
                <motion.div
                  initial={{ width: 0, opacity: 0, marginLeft: 0 }}
                  animate={{ width: "auto", opacity: 1, marginLeft: 10 }}
                  transition={{
                    ...spring,
                    opacity: { type: "spring", stiffness: 800, damping: 30, mass: 0.3 },
                  }}
                  className="overflow-hidden origin-left"
                >
                  <Toolbar
                    aria-label={`${componentName} frame`}
                    className="flex items-center whitespace-nowrap w-max"
                  >
                    <Divider className="mx-2" />
                    {size && (
                      <>
                        <SizeMenu
                          size={size.value}
                          onSizeChange={size.onChange}
                          huggedHeight={size.huggedHeight}
                          Covers={size.Covers}
                        />
                        <Divider className="mx-1.5" />
                      </>
                    )}
                    {onSeeCode && (
                      <IconBtn icon={<Code size={14} aria-hidden="true" />} label="Code" size={26} onClick={onSeeCode} />
                    )}
                    <IconBtn icon={<RefreshCw size={14} aria-hidden="true" />} ariaLabel="Refresh" size={26} onClick={onRefresh} />
                    <IconBtn icon={<Maximize2 size={14} aria-hidden="true" />} ariaLabel="Full screen" size={26} onClick={onFullscreen} />
                  </Toolbar>
                </motion.div>
              )}
            </motion.div>
          </div>
        </div>
      </div>
    </LayoutGroup>
  );
};
