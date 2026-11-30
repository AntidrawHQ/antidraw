import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore, useStoreApi } from "@xyflow/react";
import { DropdownMenu } from "radix-ui";
import { useCanvasControls, type FrameNode } from "@/renderer/canvas/Canvas";
import { CoversCanvas } from "@/renderer/lib/thumbnail";
import { cn } from "@/renderer/lib/utils";
import { MENU, menuItem } from "@/renderer/dashboard/kit";
import { keyLabel, useCommand } from "@/renderer/keys/react";
import { hasSelectedText } from "@/renderer/keys/context";
import { CLIP_TYPE, useFrameEdits, type FrameEdits } from "./use-frame-edits";

// The canvas's editing: its shortcuts, the clipboard, and its right-click
// menu. Rendered inside the Canvas.
//
// Its keys are commands in the app's keymap (keys/keymap): bound there, with
// when each applies (a workspace up, not typing, not in a dialog), and
// handled here, on this canvas's frames, while it's mounted. A command that
// has nothing to act on returns false, and the key is the page's (Mod+A with
// no frames to select still selects the page's text).
//
// Copy, cut and paste come as the page's clipboard events, not as keys: the
// window's Edit menu has the keys, and either way the page gets the event.
// Inside a frame (one that's interactive) the keys are the frame's page's, so
// its text copies as text.

// The menu's own, outside the canvas, but a press there is still the canvas's.
const MENU_ATTR = "data-canvas-menu";

// The menu as it opened: where, on which frames (null: on the canvas around
// them), and whether there were frames to paste. Kept from the click, as the
// selection it makes isn't the canvas's until after the menu is drawn.
type Menu = {
  x: number;
  y: number;
  frames: { componentName: string; url: string }[] | null;
  canPaste: boolean;
};

export const CanvasEditing = ({
  workspaceId,
  keysOff,
  onFullscreen,
  onSeeCode,
}: {
  workspaceId: string;
  // Out of sight (under the dashboard).
  keysOff: boolean;
  onFullscreen: (url: string) => void;
  onSeeCode: (componentName: string) => void;
}) => {
  const edits = useFrameEdits(workspaceId);
  const controls = useCanvasControls();
  const store = useStoreApi<FrameNode>();
  const domNode = useStore((s) => s.domNode);

  // Under the dashboard: no menu.
  const keysOffRef = useRef(keysOff);
  keysOffRef.current = keysOff;

  // Each move the user makes, to undo.
  useEffect(() => controls.onFramesMoved(edits.recordMoves), [controls, edits]);

  const [menu, setMenu] = useState<Menu | null>(null);
  // Where the pointer is on the canvas, for a paste.
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!domNode) return;
    const onPress = (e: PointerEvent) => {
      // Text selected elsewhere in the window (a chat message) stays selected
      // through a press on a frame, and a copy would be of it, not the frame.
      const selection = document.getSelection();
      if (domNode.contains(e.target as Node) && selection && hasSelectedText(selection) && !domNode.contains(selection.anchorNode)) {
        selection.removeAllRanges();
      }
    };
    const onMove = (e: PointerEvent) => {
      pointerRef.current = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      pointerRef.current = null;
    };
    document.addEventListener("pointerdown", onPress, true);
    domNode.addEventListener("pointermove", onMove);
    domNode.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointerdown", onPress, true);
      domNode.removeEventListener("pointermove", onMove);
      domNode.removeEventListener("pointerleave", onLeave);
    };
  }, [domNode]);

  // The clipboard: the selected frames, when there are some (the keymap
  // leaves selected text to the page), and the frames copied here, when the
  // clipboard still has them.
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const copyOrCut = (e: ClipboardEvent) => {
    if (!e.clipboardData) return false;
    const clip = e.type === "cut" ? edits.cut("clipboard") : edits.copy("clipboard");
    if (!clip) return false;
    e.clipboardData.setData(CLIP_TYPE, clip.id);
    e.clipboardData.setData("text/plain", clip.text);
  };
  useCommand<ClipboardEvent>("canvas.copy", copyOrCut);
  useCommand<ClipboardEvent>("canvas.cut", copyOrCut);
  useCommand<ClipboardEvent>("canvas.paste", (e) => {
    if (!edits.holdsClip(e.clipboardData)) return false;
    edits.paste(pointerRef.current, "clipboard");
  });

  const anySelected = () => edits.selectedFrames().length > 0;
  useCommand("canvas.duplicate", () => anySelected() && (edits.duplicate("shortcut"), true));
  useCommand("canvas.delete", () => anySelected() && (edits.deleteSelected("shortcut"), true));
  useCommand("canvas.undo", () => edits.undo("shortcut"));
  useCommand("canvas.redo", () => edits.redo("shortcut"));
  useCommand("canvas.selectAll", () => store.getState().nodes.length > 0 && (edits.selectAll(), true));
  // With no tool on (the keymap's), after a frame's own Escape (leaving its
  // interactive mode: it names the key its own, data-owns-keys).
  useCommand("canvas.deselect", () => edits.clearSelection());
  // Frame to frame, from the canvas: a button's Tab is the button's, and with
  // no frames to step to, Tab is the page's (the onboarding's).
  const step = (direction: 1 | -1) => () => {
    if (document.activeElement?.closest("button, a, [role=button], [role=menuitem]")) return false;
    if (store.getState().nodes.length === 0) return false;
    edits.step(direction);
  };
  useCommand("canvas.next", step(1));
  useCommand("canvas.previous", step(-1));

  // The right-click menu, on a frame (selecting it, if it wasn't) or on the
  // canvas around them.
  useEffect(() => {
    if (!domNode) return;
    const open = (at: { x: number; y: number }) => {
      if (keysOffRef.current) return;
      setMenu({ ...at, frames: null, canPaste: editsRef.current.hasClip() });
    };
    // On the canvas around the frames a right press may begin a pan: React
    // Flow says once it's known to be a click (the canvas's controls).
    const offPane = controls.onPaneContextMenu(open);
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as Element;
      // The minimap's and the toolbars' own.
      if (target.closest(".react-flow__minimap, .canvas-frame-toolbar, .react-flow__panel")) return;
      if (keysOffRef.current) return;
      const id = target.closest<HTMLElement>(".react-flow__node")?.dataset.id;
      const onSelection = !!target.closest(".react-flow__nodesselection");
      // The right button on the canvas itself: React Flow's to tell. (Not
      // Ctrl+click or the menu key, which pan nothing and it never reports.)
      if (!id && !onSelection && e.button === 2 && target.closest(".react-flow__pane")) return;
      e.preventDefault();
      const frame = id ? store.getState().nodeLookup.get(id) : undefined;
      // A frame that wasn't selected is, alone; one that was keeps the rest.
      const picked = frame && !frame.selected ? [frame] : editsRef.current.selectedFrames();
      if (frame && !frame.selected) store.getState().addSelectedNodes([frame.id]);
      setMenu({
        x: e.clientX,
        y: e.clientY,
        frames: frame || onSelection ? picked.map((n) => ({ componentName: n.data.componentName, url: n.data.url })) : null,
        canPaste: editsRef.current.hasClip(),
      });
    };
    domNode.addEventListener("contextmenu", onContextMenu);
    return () => {
      offPane();
      domNode.removeEventListener("contextmenu", onContextMenu);
    };
  }, [domNode, store, controls]);

  return <CanvasMenu menu={menu} onClose={() => setMenu(null)} edits={edits} onFullscreen={onFullscreen} onSeeCode={onSeeCode} />;
};

// The menu's Copy and Cut have no clipboard event to write to: the system
// clipboard gets the names as text, which a paste knows them by.
const writeText = (text: string) => void navigator.clipboard?.writeText(text).catch(() => {});

const CanvasMenu = ({
  menu,
  onClose,
  edits,
  onFullscreen,
  onSeeCode,
}: {
  menu: Menu | null;
  onClose: () => void;
  edits: FrameEdits;
  onFullscreen: (url: string) => void;
  onSeeCode: (componentName: string) => void;
}) => {
  const frames = menu?.frames ?? [];
  const one = frames.length === 1 ? frames[0]! : null;

  return (
    <DropdownMenu.Root open={!!menu} onOpenChange={(open) => !open && onClose()}>
      <DropdownMenu.Trigger asChild>
        {/* Where the menu opens: the click. */}
        <div aria-hidden style={{ position: "fixed", left: menu?.x ?? 0, top: menu?.y ?? 0, width: 0, height: 0 }} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          {...{ [MENU_ATTR]: "" }}
          align="start"
          side="bottom"
          sideOffset={2}
          collisionPadding={8}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className={cn("z-50 w-56", MENU)}
        >
          {menu?.frames ? (
            <>
              <Item
                label="Copy"
                shortcut={keyLabel("canvas.copy")}
                onSelect={() => {
                  const clip = edits.copy("menu");
                  if (clip) writeText(clip.text);
                }}
              />
              <Item
                label="Cut"
                shortcut={keyLabel("canvas.cut")}
                onSelect={() => {
                  const clip = edits.cut("menu");
                  if (clip) writeText(clip.text);
                }}
              />
              <Item label="Paste" shortcut={keyLabel("canvas.paste")} disabled={!menu.canPaste} onSelect={() => edits.paste(null, "menu")} />
              <Item label="Duplicate" shortcut={keyLabel("canvas.duplicate")} onSelect={() => edits.duplicate("menu")} />
              {one && (
                <>
                  <Separator />
                  <Item label="Open in window" onSelect={() => onFullscreen(one.url)} />
                  <Item label="See code" onSelect={() => onSeeCode(one.componentName)} />
                </>
              )}
              <Separator />
              <Item
                label={frames.length > 1 ? `Delete ${frames.length} frames` : "Delete"}
                shortcut={keyLabel("canvas.delete")}
                danger
                onSelect={() => edits.deleteSelected("menu")}
              />
            </>
          ) : (
            <>
              <Item
                label="Paste here"
                shortcut={keyLabel("canvas.paste")}
                disabled={!menu?.canPaste}
                onSelect={() => menu && edits.paste({ x: menu.x, y: menu.y }, "menu")}
              />
              <Item label="Select all" shortcut={keyLabel("canvas.selectAll")} onSelect={() => edits.selectAll()} />
            </>
          )}
          <CoversCanvas />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

const Item = ({
  label,
  shortcut,
  onSelect,
  disabled,
  danger,
}: {
  label: ReactNode;
  shortcut?: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}) => (
  <DropdownMenu.Item
    disabled={disabled}
    onSelect={onSelect}
    className={cn(
      menuItem,
      "cursor-default justify-between gap-6 outline-none data-[highlighted]:bg-[#373737] data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
      danger ? "text-[#f08a8a]" : "text-[#E9E9E9]",
    )}
  >
    <span>{label}</span>
    {shortcut && <span className="text-[12px] text-[#9B9B9B]">{shortcut}</span>}
  </DropdownMenu.Item>
);

const Separator = () => <DropdownMenu.Separator className="mx-1 my-1 h-px bg-[#373737]" />;
