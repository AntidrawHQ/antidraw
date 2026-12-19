/**
 * ONBOARDING: the step after the first workspace is made. Two ways to work
 * on its canvas: the chat built into Antidraw, and the agents the user
 * already has, connected over MCP. Every agent is a row with its own "Add",
 * so the list shows which are added or connected at a glance, and a row opens
 * to its manual steps. With that many small buttons, "Add" is the quiet one
 * and "Open workspace" is the page's one solid button (in Antidraw Light, a
 * white one on a hairline).
 */
import { ArrowRight } from "lucide-react";
import { track } from "@/renderer/lib/analytics";
import { useAgentStates } from "./agent-states";
import { AGENTS } from "./agents";
import { FOCUS, cx } from "./McpParts";
import { TwoWaysRows } from "./TwoWaysRows";

// Leaving the step, counted with the agents whose config has Antidraw by then.
const OpenWorkspace = ({ onOpenWorkspace }: { onOpenWorkspace: () => void }) => {
  const { state } = useAgentStates();
  const open = () => {
    const added = AGENTS.filter((a) => state(a.id) === "added").map((a) => a.id);
    track("onboarding_two_ways_continued", { agents_added: added, agents_added_count: added.length });
    onOpenWorkspace();
  };
  return (
    <button
      type="button"
      onClick={open}
      className={cx(
        "group flex h-9 w-fit items-center gap-1.5 rounded-[10px] pl-3.5 pr-3 text-[14px] font-medium transition-colors",
        "bg-neutral-100 text-neutral-900 hover:bg-white",
        "light:border light:border-[#E6E6E6] light:bg-white light:text-[#1E1E1E] light:shadow-[0_1px_2px_rgba(0,0,0,0.04)] light:hover:bg-black/[0.02]",
        FOCUS,
      )}
    >
      Open workspace
      <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={1.75} />
    </button>
  );
};

export const OnboardingTwoWays = ({ onOpenWorkspace }: { onOpenWorkspace: () => void }) => (
  // The page scrolls under the titlebar: an open row is taller than the window.
  // font-[450]: a touch heavier than the app's 400, so small grey text on the
  // dark background reads without effort.
  <div
    className="h-full w-full overflow-y-auto font-[450] [color-scheme:dark] light:[color-scheme:light]"
    style={{ scrollbarWidth: "thin", scrollbarColor: "var(--ad-scroll) transparent" }}
  >
    <div className="flex min-h-full w-full cursor-default items-start justify-center bg-(--ad-app) px-6 py-16 antialiased">
      <div className="flex w-full max-w-[600px] flex-col">
        <h1 className="m-0 text-[28px] font-medium leading-8 tracking-[-0.035em] text-(--ad-text-1)">Two ways to work</h1>
        <p className="mt-3 text-[14px] leading-[22px] text-(--ad-text-4)">
          Use the chat built into Antidraw, or connect the agents you already use.
          <br />
          They work on the same canvas, so you can use both.
        </p>
        <div className="mt-8 flex animate-[onb-fadein_0.3s_ease] flex-col gap-3">
          <TwoWaysRows />
        </div>
        <div className="mt-8">
          <OpenWorkspace onOpenWorkspace={onOpenWorkspace} />
        </div>
      </div>
    </div>
  </div>
);
