import { useEffect, useMemo, useRef, useState } from "react";
import { useCommand } from "@/renderer/keys/react";
import { useDesignStore } from "@/renderer/design/store";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { CoversCanvas } from "@/renderer/lib/thumbnail";
import { cn } from "@/renderer/lib/utils";
import { ComponentSearch } from "./ComponentSearch";

// ⌘F (Ctrl+F off macOS) finds a component, on any page, and goes to it, as a
// Pages panel's component row does: at once, no flight. Rendered over the canvases, so
// it stays open as it goes from page to page.
//
// Open, it stays open (like a browser's find) until Esc, × or a click outside
// it; ⌘F again puts the focus back in it with its text selected. Closed and reopened, it has
// the last query.

export const CanvasFind = ({
  components,
  keysOff = false,
}: {
  components: { name: string }[];
  // Out of sight (under the dashboard), or no frames to find: ⌘F isn't the
  // canvas's, and an open find closes (keeping its query).
  keysOff?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const lastQuery = useRef("");
  const card = useRef<HTMLDivElement>(null);
  const names = useMemo(() => components.map((c) => c.name), [components]);
  // The right panel hidden, its Show button has the corner.
  const panelOpen = useDesignStore((s) => s.panelOpen);

  // The keymap's canvas.find (Mod+F), typing or not. With its keys off, the
  // key passes on.
  useCommand("canvas.find", () => {
    if (keysOff) return false;
    const input = card.current?.querySelector("input");
    if (input) {
      input.focus();
      input.select();
    } else setOpen(true);
  });

  const close = () => {
    // Only when open: closed (keysOff coming on), the query stays as it was.
    const input = card.current?.querySelector("input");
    if (input) lastQuery.current = input.value;
    setOpen(false);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (keysOff) closeRef.current();
  }, [keysOff]);

  // A click outside it closes it: anywhere in the window, or into a frame
  // (a frame is its own document, so that click only shows as the window's blur).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) closeRef.current();
    };
    const onBlur = () =>
      setTimeout(() => {
        if (document.activeElement instanceof HTMLIFrameElement) closeRef.current();
      });
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={card}
      className={cn(
        "absolute z-40",
        panelOpen ? "right-3 top-3" : "right-[60px] top-4",
      )}
    >
      {/* Over the canvas: not in its thumbnail. */}
      <CoversCanvas />
      <ComponentSearch
        components={names}
        initialQuery={lastQuery.current}
        onGoTo={(name) => useWorkspaceStore.getState().setFocusComponentName(name, true)}
        onClose={close}
      />
    </div>
  );
};
