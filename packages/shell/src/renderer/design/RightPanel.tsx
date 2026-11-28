/**
 * The right panel, docked at the canvas's right: 280px to start, wider by
 * its left edge. Three sections: Design, Comments and Code. Picking
 * Inspect (I) opens Design, Comment (C) opens Comments and a frame's See
 * Code opens Code; a tab only changes the section, never the tool. Design's footer is the
 * canvas's edit bar (EditBar).
 */
import { useEffect, useRef } from "react";
import { PanelRight, PanelRightClose } from "lucide-react";
import { cn } from "@/renderer/lib/utils";
import { CodeSection } from "./CodeSection";
import { DesignSection } from "./sections";
import { IconButton, MONO } from "./dial";
import { useOutbox } from "./Outbox";
import { PANEL_W, useDesignStore, useTab, type Tab } from "./store";
import { useDesign } from "./use-design";
import { track } from "@/renderer/lib/analytics";
import { useWorkspaceStore } from "@/renderer/store/workspace";

const setTab = (t: Tab) => useDesignStore.getState().setTab(t);

const TABS: { tab: Tab; label: string; title: string }[] = [
  { tab: "design", label: "Design", title: "Design (I)" },
  { tab: "comments", label: "Comments", title: "Comments (C)" },
  { tab: "code", label: "Code", title: "Code" },
];

// ⌥⌘B shows and hides the panel, as VS Code's secondary side bar, beside
// ⌘B for the side panel (Ctrl+Alt+B off macOS). By the key, not the
// character: Option makes B "∫".
const isMac = navigator.userAgent.includes("Mac");
const KEYS = isMac ? "⌥⌘B" : "Ctrl+Alt+B";
const useToggleKey = () =>
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      // Off macOS, AltGr arrives as Ctrl+Alt: AltGr+B types a character on some layouts ({ in Hungarian).
      if (e.code !== "KeyB" || !mod || !e.altKey || e.shiftKey || e.getModifierState("AltGraph")) return;
      const w = useWorkspaceStore.getState();
      // Under the dashboard there's no panel on screen to fold.
      if (w.dashboardShown) return;
      e.preventDefault();
      const s = useDesignStore.getState();
      // With the chrome hidden (Mod+\), it comes back with the panel open.
      const open = w.uiHidden || !s.panelOpen;
      track("panel_toggled", { panel: "right", open, via: "shortcut" });
      w.setUiHidden(false);
      s.setPanelOpen(open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

// Quiet tabs, as Figma's Design / Prototype and Framer's Agent / Style:
// medium, no underline; the open one sits on a faint chip that
// slides between them, the other reads dim.
const Tabs = ({ tab, changes, drafts }: { tab: Tab; changes: number; drafts: number }) => (
  <div className="flex items-center gap-0.5">
    {TABS.map(({ tab: t, label, title }) => {
      const on = tab === t;
      const mark =
        t === "design"
          ? changes > 0 && <span className="size-1 rounded-full bg-[#60a5fa]/80" />
          : t === "comments" && drafts > 0 && <span className={cn(MONO, "text-[11px] text-white/55")}>{drafts}</span>;
      return (
        <button
          key={t}
          type="button"
          title={title}
          onClick={() => {
            if (t !== tab) track("right_panel_tab_selected", { tab: t });
            setTab(t);
          }}
          className={cn(
            "relative flex h-6 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] font-medium",
            on ? "text-white/85" : "text-white/55 hover:text-white/65",
          )}
        >
          {on && <span className="absolute inset-0 rounded-md bg-white/[0.06]" />}
          <span className="relative">{label}</span>
          {mark && <span className="relative flex items-center">{mark}</span>}
        </button>
      );
    })}
  </div>
);

const DesignBody = ({ d }: { d: ReturnType<typeof useDesign> }) => (
  <DesignSection
    selected={d.key}
    s={d.current?.now ?? null}
    base={d.current?.base ?? null}
    text={d.current?.text ?? false}
    set={d.set}
    size={d.selection ? { w: d.selection.info.rect.width, h: d.selection.info.rect.height } : { w: 0, h: 0 }}
  />
);

const floatShadow = { boxShadow: "0 4px 16px rgba(0,0,0,.4), 0 0 0 1px rgba(255,255,255,.06)" };

// The panel hidden, its button at the canvas's top right. Mounted over the
// canvas.
export const ShowPanel = () => {
  const panelOpen = useDesignStore((s) => s.panelOpen);
  const uiHidden = useWorkspaceStore((s) => s.uiHidden);
  return panelOpen || uiHidden ? null : (
    <button
      type="button"
      title={`Show panel (${KEYS})`}
      onClick={(e) => {
        e.stopPropagation();
        track("panel_toggled", { panel: "right", open: true, via: "click" });
        useDesignStore.getState().setPanelOpen(true);
      }}
      className="absolute right-4 top-4 z-30 grid size-8 place-items-center rounded-[10px] bg-[#262626] text-white/60 hover:text-white/95"
      style={floatShadow}
    >
      <PanelRight className="size-4" strokeWidth={1.75} />
    </button>
  );
};

// The panel's left edge, dragged to widen it, as the side panel's right edge
// is (components/ui/resizable-panel). The width is written straight to the
// panel while dragging and kept when let go. The handle holds the pointer
// while dragging: over a frame, its iframe would take the moves and the
// release, and the drag would never end.
const ResizeHandle = ({ panel }: { panel: React.RefObject<HTMLElement | null> }) => {
  // The width being dragged to; null when not dragging.
  const drag = useRef<number | null>(null);
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return;
    const width = drag.current;
    drag.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    e.currentTarget.classList.remove("!bg-[#71717a]");
    useDesignStore.getState().setWidth(width);
  };
  return (
    <div
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = useDesignStore.getState().width;
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        e.currentTarget.classList.add("!bg-[#71717a]");
      }}
      onPointerMove={(e) => {
        if (drag.current === null || !panel.current) return;
        // No button down: the release went somewhere else.
        if (e.buttons === 0) return end(e);
        const right = panel.current.getBoundingClientRect().right;
        drag.current = Math.min(PANEL_W.max, Math.max(PANEL_W.min, right - e.clientX));
        panel.current.style.width = `${drag.current}px`;
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      className="absolute left-0 top-0 z-10 h-full w-1 cursor-col-resize touch-none hover:bg-[#2d2d2d]"
    />
  );
};

// The panel beside the canvas.
export const RightPanel = () => {
  const uiHidden = useWorkspaceStore((s) => s.uiHidden);
  const panelOpen = useDesignStore((s) => s.panelOpen) && !uiHidden;
  const width = useDesignStore((s) => s.width);
  useToggleKey();
  const aside = useRef<HTMLElement>(null);
  const tab = useTab();
  const d = useDesign();
  const comments = useOutbox();
  return (
    panelOpen && (
      <aside
        ref={aside}
        className="dk-root relative shrink-0 overflow-hidden border-l border-[#333] bg-[#2A2A2A] text-white"
        style={{ width }}
      >
        <ResizeHandle panel={aside} />
        <div className="flex h-full flex-col">
          {/* As the side panel's header: 13px tabs, p-2, the chrome's border. */}
          <div className="flex shrink-0 items-center justify-between border-b border-[#333] p-2">
            <Tabs tab={tab} changes={d.changes.length} drafts={comments.drafts} />
            <IconButton
              title={`Hide panel (${KEYS})`}
              onClick={() => {
                track("panel_toggled", { panel: "right", open: false, via: "click" });
                useDesignStore.getState().setPanelOpen(false);
              }}
              className="text-white/55 hover:text-white/70"
            >
              <PanelRightClose className="size-3.5" strokeWidth={1.75} />
            </IconButton>
          </div>
          {tab === "code" ? (
            // The code scrolls in its own viewer, under a header that stays.
            <div className="min-h-0 flex-1">
              <CodeSection />
            </div>
          ) : (
            <div className="dk-scroll min-h-0 flex-1 overflow-y-auto">
              <div className="pb-3">{tab === "design" ? <DesignBody d={d} /> : comments.body}</div>
            </div>
          )}
          {/* Design's footer is the canvas's edit bar (EditBar). */}
          {tab === "comments" ? comments.foot : null}
        </div>
      </aside>
    )
  );
};
